import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppDialog } from './AppDialog';

type Request = { kind: 'confirm' | 'prompt'; title: string; initial?: string; resolve: (value: string | boolean | null) => void };
type DialogApi = { confirm: (message: string) => Promise<boolean>; prompt: (message: string, initial?: string) => Promise<string | null> };
const Context = createContext<DialogApi | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => () => { pending.current?.resolve(null); pending.current = null; }, []);
  function finish(result: string | boolean | null) {
    const current = pending.current;
    pending.current = null;
    setRequest(null);
    current?.resolve(result);
  }
  function open(kind: Request['kind'], title: string, initial = ''): Promise<string | boolean | null> {
    if (pending.current) return Promise.resolve(null);
    return new Promise(resolve => {
      const next = { kind, title, initial, resolve };
      pending.current = next;
      setValue(initial);
      setRequest(next);
    });
  }
  const api: DialogApi = {
    confirm: async message => (await open('confirm', message)) === true,
    prompt: async (message, initial) => { const result = await open('prompt', message, initial); return typeof result === 'string' ? result : null; },
  };
  return <Context.Provider value={api}>{children}{request && (
    <AppDialog title={request.title} onCancel={() => finish(null)}>
      <form onSubmit={event => { event.preventDefault(); finish(request.kind === 'prompt' ? value : true); }}>
        {request.kind === 'prompt' && <input autoFocus aria-label={request.title} className="gcc-control" value={value} onChange={event => setValue(event.target.value)} />}
        <div className="gcc-dialog-actions">
          <button type="button" className="gcc-btn" autoFocus={request.kind === 'confirm'} onClick={() => finish(null)}>Cancel</button>
          <button className="gcc-btn gcc-btn-primary">{request.kind === 'confirm' ? 'Confirm' : 'Save'}</button>
        </div>
      </form>
    </AppDialog>
  )}</Context.Provider>;
}

export function useDialogs(): DialogApi {
  const context = useContext(Context);
  if (!context) throw new Error('DialogProvider is required');
  return context;
}
