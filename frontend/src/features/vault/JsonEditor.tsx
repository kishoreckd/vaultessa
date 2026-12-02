import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { EditorView } from '@codemirror/view';
import { useTheme } from 'next-themes';

type Props = {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  label: string;
};

/** In-memory JSON editor/viewer. Values are never persisted by this component. */
export function JsonEditor({ value, onChange, readOnly = false, label }: Props) {
  const { resolvedTheme } = useTheme();
  return (
    <div aria-label={label} className="overflow-hidden rounded-lg border bg-[#1e1e1e] text-sm">
      <CodeMirror
        value={value}
        height={readOnly ? 'min(34rem, 65vh)' : '22rem'}
        theme={resolvedTheme === 'light' ? 'light' : 'dark'}
        extensions={[json(), EditorView.lineWrapping]}
        editable={!readOnly}
        readOnly={readOnly}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: !readOnly,
          highlightActiveLineGutter: !readOnly,
          bracketMatching: true,
          closeBrackets: !readOnly,
          autocompletion: !readOnly,
        }}
        onChange={onChange}
      />
    </div>
  );
}
