import logging
import secrets

from fastapi import BackgroundTasks, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import InterfaceError, OperationalError, SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import get_settings
from app.utils.validation.json_validator import JsonResponse

logger = logging.getLogger("vaultessa")
if not logger.handlers:
    # Hosts like Vercel only show stdout/stderr; make sure tracebacks actually reach them.
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s %(name)s %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)

CODE_FOR_STATUS = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "NOT_FOUND",
    409: "CONFLICT",
    413: "VALIDATION_ERROR",
    415: "VALIDATION_ERROR",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
}


class AppError(Exception):
    """Expected, user-facing errors. Anything else becomes a 500."""

    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message

    @classmethod
    def bad_request(cls, message: str) -> "AppError":
        return cls(400, "VALIDATION_ERROR", message)

    @classmethod
    def unauthorized(cls, message: str = "Authentication required") -> "AppError":
        return cls(401, "UNAUTHORIZED", message)

    @classmethod
    def forbidden(cls, message: str = "You do not have permission to do this") -> "AppError":
        return cls(403, "FORBIDDEN", message)

    @classmethod
    def not_found(cls, message: str = "Not found") -> "AppError":
        return cls(404, "NOT_FOUND", message)

    @classmethod
    def conflict(cls, message: str) -> "AppError":
        return cls(409, "CONFLICT", message)

    @classmethod
    def rate_limited(cls) -> "AppError":
        return cls(429, "RATE_LIMITED", "Too many requests. Please slow down.")


def error_response(exc: AppError, background: BackgroundTasks | None = None) -> JSONResponse:
    """Error response that still runs background tasks (e.g. a security email).

    Raising an exception would skip them, so endpoints that must notify on failure return this instead.
    """
    return JsonResponse.create(
        **error_body(exc.code, exc.message), status_code=exc.status_code, background=background
    )


def error_body(code: str, message: str, details: list | None = None, **extra: str) -> dict:
    error: dict = {"code": code, "message": message, **extra}
    if details is not None:
        error["details"] = details
    return JsonResponse.body(
        "error", message, {key: value for key, value in error.items() if key != "message"}
    )


def _validation_details(errors: list) -> list[dict]:
    # Drop the location prefix ("body", "query", ...) and never echo the submitted input back.
    return [
        {"path": ".".join(str(p) for p in err.get("loc", ())[1:]), "message": err.get("msg", "Invalid value")}
        for err in errors
    ]


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return JsonResponse.create(**error_body(exc.code, exc.message), status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def handle_request_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = _validation_details(list(exc.errors()))
        return JsonResponse.create(
            **error_body("VALIDATION_ERROR", "Invalid request", details), status_code=400
        )

    @app.exception_handler(ValidationError)
    async def handle_validation(_: Request, exc: ValidationError) -> JSONResponse:
        details = [{"path": ".".join(str(p) for p in e["loc"]), "message": e["msg"]} for e in exc.errors()]
        return JsonResponse.create(
            **error_body("VALIDATION_ERROR", "Invalid request", details), status_code=400
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = CODE_FOR_STATUS.get(exc.status_code, "INTERNAL")
        message = "Route not found" if exc.status_code in (404, 405) else str(exc.detail)
        return JsonResponse.create(
            **error_body(code, message), status_code=exc.status_code, headers=exc.headers
        )

    @app.exception_handler(SQLAlchemyError)
    async def handle_database(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        reference = secrets.token_hex(4)
        reason = classify_db_error(exc)
        # Traceback goes to the server log only; the client gets a safe reason and a reference to search for.
        logger.error(
            "database error ref=%s reason=%s on %s %s",
            reference,
            reason,
            request.method,
            request.url.path,
            exc_info=exc,
        )
        if reason in DB_CONNECTION_REASONS:
            return JsonResponse.create(
                **error_body(
                    "DATABASE_UNAVAILABLE",
                    f"Can't reach the vault database right now. Try again shortly. (ref {reference})",
                    reference=reference,
                ),
                status_code=503,
            )
        return _internal_error(reference, exc)

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        reference = secrets.token_hex(4)
        logger.error(
            "unhandled error ref=%s on %s %s", reference, request.method, request.url.path, exc_info=exc
        )
        return _internal_error(reference, exc)


def _internal_error(reference: str, exc: Exception) -> JSONResponse:
    extra: dict = {"reference": reference}
    if not get_settings().is_production:
        # Local/test only: production never echoes exception text, which can contain SQL or hostnames.
        extra["debug"] = f"{type(exc).__name__}: {str(exc)[:500]}"
    return JsonResponse.create(
        **error_body("INTERNAL", f"Something went wrong (ref {reference})", **extra), status_code=500
    )


DB_CONNECTION_REASONS = frozenset(
    {"auth_failed", "host_not_found", "connection_refused", "timeout", "ssl", "connection_failed"}
)

# Matched against the driver's message; only the resulting label ever leaves the server.
_DB_REASON_PATTERNS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("auth_failed", ("password authentication failed", "tenant or user not found", "no pg_hba.conf")),
    (
        "host_not_found",
        ("could not translate host name", "name or service not known", "nodename nor servname"),
    ),
    ("connection_refused", ("connection refused",)),
    ("timeout", ("timeout expired", "timed out", "canceling statement due to statement timeout")),
    ("ssl", ("ssl",)),
    ("prepared_statement", ("prepared statement",)),
    ("missing_table", ("does not exist",)),
)


def classify_db_error(exc: BaseException) -> str:
    """Map a database exception to a safe, coarse reason label (no hosts, users or SQL)."""
    text = str(getattr(exc, "orig", None) or exc).lower()
    for reason, needles in _DB_REASON_PATTERNS:
        if any(needle in text for needle in needles):
            return reason
    if isinstance(exc, OperationalError | InterfaceError):
        return "connection_failed"
    return "query_failed"
