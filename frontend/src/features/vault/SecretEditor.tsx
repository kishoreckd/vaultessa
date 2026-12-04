import { useStrengthEstimator } from "@/hooks/useStrengthEstimator";
import { useId, useRef, useState, type ChangeEvent, type SubmitEvent } from "react";
import { LoaderCircle, Lock, Upload } from "lucide-react";
import { toast } from "sonner";
import { Drawer } from "@/components/common/drawer";
import { confirmAction } from "@/components/common/confirm-dialog";
import { ExpirationPicker } from "@/components/common/expiration-picker";
import {
  FormField,
  TextareaField,
  TextField,
} from "@/components/common/form-field";
import { PasswordInput } from "@/components/common/password-input";
import { CardScanner } from "./CardScanner";
import { JsonEditor } from "./JsonEditor";
import { CustomFieldsEditor, customFieldErrors } from "./CustomFieldsEditor";
import { GeneratorPanel } from "@/features/generator/GeneratorPanel";
import { StrengthMeter } from "@/components/common/strength-meter";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SECRET_TYPES, type SecretType } from "@/api/vault/types";
import {
  DEFAULT_GENERATOR_OPTIONS,
  estimateStrength,
  generatePassword,
} from "@/lib/crypto";
import { cn } from "@/lib/utils";
import { useFormErrors } from "@/hooks/useFormErrors";
import { normalizeUrl, urlError } from "@/lib/validation";
import { useSaveSecret } from "./hooks";
import {
  cleanPayload,
  getField,
  setField,
  TEMPLATES,
  type FieldDef,
} from "./secretTemplates";
import type {
  DecryptedFolder,
  DecryptedItem,
  SecretPayload,
} from "./vaultTypes";

const NO_FOLDER = "none";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing?: DecryptedItem;
  folders: DecryptedFolder[];
  defaultFolderId: string | null;
  defaultType?: SecretType;
  onSaved?: (id: string) => void;
};

/** Create / edit an item in a right-side drawer. */
export function SecretEditorDrawer({
  open,
  onOpenChange,
  existing,
  ...rest
}: Props) {
  useStrengthEstimator();
  const formId = useId();
  const save = useSaveSecret();
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={existing ? `Edit “${existing.data.name}”` : "New item"}
      description={
        <span className="flex items-center gap-1.5">
          <Lock className="size-3.5" /> Encrypted on this device before it’s
          saved.
        </span>
      }
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={save.isPending}>
            {save.isPending && <LoaderCircle className="animate-spin" />}
            {save.isPending
              ? "Saving…"
              : existing
                ? "Save changes"
                : "Save item"}
          </Button>
        </>
      }
    >
      {open && (
        <SecretForm
          key={existing?.id ?? `new-${rest.defaultType}`}
          formId={formId}
          existing={existing}
          save={save}
          onDone={(id) => {
            onOpenChange(false);
            rest.onSaved?.(id);
          }}
          {...rest}
        />
      )}
    </Drawer>
  );
}

function SecretForm({
  formId,
  existing,
  folders,
  defaultFolderId,
  defaultType = "LOGIN",
  save,
  onDone,
}: Omit<Props, "open" | "onOpenChange" | "onSaved"> & {
  formId: string;
  save: ReturnType<typeof useSaveSecret>;
  onDone: (id: string) => void;
}) {
  const [type, setType] = useState<SecretType>(existing?.type ?? defaultType);
  const [data, setData] = useState<SecretPayload>(
    existing?.data ?? { name: "" },
  );
  const [folderId, setFolderId] = useState<string | null>(
    existing ? existing.folderId : defaultFolderId,
  );
  const [expiry, setExpiry] = useState<string | null>(existing?.expiresAt ?? null);
  const jsonFileInput = useRef<HTMLInputElement>(null);
  const template = TEMPLATES[type];
  const { formRef, errors, validate, clear } = useFormErrors<string>();
  const update = (key: string) => (value: string) => {
    setData((d) => setField(d, key, value));
    clear(key);
  };

  async function uploadJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) {
      toast.error("JSON file is too large", { description: "Choose a file smaller than 1 MB." });
      return;
    }
    try {
      const formatted = JSON.stringify(JSON.parse(await file.text()), null, 2);
      setData((current) => {
        const named = current.name.trim()
          ? current
          : { ...current, name: file.name.replace(/\.json$/i, "") };
        return setField(named, "json", formatted);
      });
      clear("json");
      clear("name");
      toast.success("JSON file loaded", { description: "Review the values, then save the item." });
    } catch {
      toast.error("Couldn’t read this JSON file", { description: "Choose a valid .json file." });
    }
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const checks: Record<string, string | null> = {
      name: data.name.trim() ? null : "Give this item a name.",
      expiry:
        !expiry || Number.isFinite(Date.parse(expiry))
          ? null
          : "Choose a valid expiration date.",
      ...customFieldErrors(data.customFields),
    };
    for (const f of template.fields) {
      const value = getField(data, f.key) ?? "";
      checks[f.key] = f.link ? urlError(value) : (f.validate?.(value) ?? null);
    }
    if (!validate(checks)) return;
    const destination = folders.find((folder) => folder.id === folderId);
    const previous = folders.find((folder) => folder.id === existing?.folderId);
    if (
      folderId !== existing?.folderId &&
      (destination?.memberCount || previous?.memberCount) &&
      !(await confirmAction({
        title: "Save item and change access?",
        description: `${destination?.memberCount ? "Everyone in the destination folder will gain access. " : ""}${previous?.memberCount ? "Access inherited from the previous folder will end. " : ""}Separate item shares remain.`,
        confirmLabel: "Save item",
      }))
    )
      return;

    // "github.com" → "https://github.com" so links in the detail view work.
    let payload = data;
    if (type === "JSON" && data.fields?.json) {
      payload = setField(
        payload,
        "json",
        JSON.stringify(JSON.parse(data.fields.json), null, 2),
      );
    }
    for (const f of template.fields) {
      const value = getField(data, f.key);
      if (f.link && value)
        payload = setField(payload, f.key, normalizeUrl(value) ?? value);
    }
    const item = await save.mutateAsync({
      existing,
      type,
      data: cleanPayload(payload),
      folderId,
      expiresAt: expiry,
    });
    toast.success(existing ? "Changes saved" : `${template.label} saved`, {
      description: existing
        ? undefined
        : `“${data.name.trim()}” is now in your vault.`,
    });
    onDone(item.id);
  }

  return (
    <form
      id={formId}
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="grid gap-5"
    >
      {existing ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <template.icon className="size-4" /> {template.label}
        </div>
      ) : (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">
            What are you saving?
          </legend>
          <div className="grid grid-cols-3 gap-2" role="radiogroup">
            {SECRET_TYPES.map((t) => {
              const option = TEMPLATES[t];
              const active = t === type;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={option.description}
                  onClick={() => {
                    setType(t);
                    validate({});
                  }}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "border-primary bg-primary/5 text-primary"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <option.icon className="size-5" />
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {template.description}
          </p>
        </fieldset>
      )}

      <TextField
        label="Name"
        required
        maxLength={200}
        autoFocus
        placeholder={
          type === "LOGIN" ? "e.g. GitHub" : `e.g. ${template.label}`
        }
        value={data.name}
        error={errors.name}
        onChange={(e) => {
          setData((d) => ({ ...d, name: e.target.value }));
          clear("name");
        }}
      />

      {type === "CARD" && (
        <CardScanner
          onApply={(card) => {
            setData((current) =>
              Object.entries(card).reduce(
                (next, [key, value]) =>
                  value.trim() ? setField(next, key, value.trim()) : next,
                current,
              ),
            );
            for (const key of Object.keys(card)) clear(key);
          }}
        />
      )}

      {type === "JSON" && (
        <div className="flex items-center gap-2">
          <input
            ref={jsonFileInput}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="Upload JSON file"
            onChange={uploadJson}
          />
          <Button type="button" variant="outline" onClick={() => jsonFileInput.current?.click()}>
            <Upload /> Upload JSON file
          </Button>
          <span className="text-xs text-muted-foreground">Up to 1 MB</span>
        </div>
      )}

      {template.fields.map((field) =>
        type === "JSON" && field.key === "json" ? (
          <FormField key={field.key} id={`${formId}-json`} label={field.label} error={errors[field.key]}>
            <JsonEditor
              value={getField(data, field.key) ?? ""}
              onChange={update(field.key)}
              label="JSON data editor"
            />
          </FormField>
        ) : (
          <FieldInput
            key={field.key}
            field={field}
            value={getField(data, field.key) ?? ""}
            error={errors[field.key]}
            onChange={update(field.key)}
          />
        ),
      )}

      <CustomFieldsEditor
        fields={data.customFields ?? []}
        errors={errors}
        onChange={(customFields, changed) => {
          const before = data.customFields ?? [];
          setData((d) => ({ ...d, customFields }));
          // A removed row shifts the rest up, so clear every row's error; an edit clears only its own.
          if (changed === undefined) before.forEach((_, i) => clear(`custom-${i}`));
          else clear(`custom-${changed}`);
        }}
      />

      <TextareaField
        label={template.notesLabel}
        rows={type === "SECURE_NOTE" ? 8 : 3}
        value={data.notes ?? ""}
        onChange={(e) => setData((d) => ({ ...d, notes: e.target.value }))}
      />
      <FormField id={`${formId}-expiry`} label="Expiration date">
        <ExpirationPicker
          id={`${formId}-expiry`}
          value={expiry}
          error={errors.expiry}
          onChange={(value) => {
            setExpiry(value);
            clear("expiry");
          }}
        />
      </FormField>

      <FormField id={`${formId}-folder`} label="Folder">
        <Select
          disabled={!!existing?.inheritedFolderId}
          value={folderId ?? NO_FOLDER}
          onValueChange={(v) => setFolderId(v === NO_FOLDER ? null : v)}
        >
          <SelectTrigger id={`${formId}-folder`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_FOLDER}>No folder</SelectItem>
            {folders
              .filter((f) => f.isOwner !== false || f.id === existing?.folderId)
              .map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                  {f.memberCount ? " (shared)" : ""}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {existing?.inheritedFolderId ? (
          <p className="text-xs text-muted-foreground">
            The owner manages this shared folder. Your changes are visible to
            everyone with access.
          </p>
        ) : (
          !!folders.find((f) => f.id === folderId)?.memberCount && (
            <p className="text-xs text-muted-foreground">
              Everyone with access to this folder will also have access to this
              item.
            </p>
          )
        )}
      </FormField>
    </form>
  );
}

function FieldInput({
  field,
  value,
  error,
  onChange,
}: {
  field: FieldDef;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  if (field.multiline) {
    return (
      <TextareaField
        label={field.label}
        error={error}
        rows={field.secret ? 5 : 3}
        spellCheck={false}
        placeholder={field.placeholder}
        className={cn(
          field.mono && "[&_textarea]:font-mono [&_textarea]:text-xs",
        )}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (field.secret) {
    return (
      <div className="grid gap-2">
        <PasswordInput
          label={field.label}
          error={error}
          autoComplete="new-password"
          placeholder={field.placeholder}
          className={cn(field.mono && "[&_input]:font-mono")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onGenerate={
            field.generate
              ? () => onChange(generatePassword(DEFAULT_GENERATOR_OPTIONS))
              : undefined
          }
        />
        {field.generate && value && (
          <StrengthMeter strength={estimateStrength(value)} />
        )}
        {field.generate && (
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Password options
            </summary>
            <div className="pt-4">
              <GeneratorPanel onUse={onChange} />
            </div>
          </details>
        )}
      </div>
    );
  }
  return (
    <TextField
      label={field.label}
      error={error}
      inputMode={field.link ? "url" : undefined}
      autoComplete="off"
      spellCheck={false}
      placeholder={field.placeholder}
      className={cn(field.mono && "[&_input]:font-mono")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
