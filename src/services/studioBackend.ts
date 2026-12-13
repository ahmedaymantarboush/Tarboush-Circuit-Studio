/**
 * Client for the local studio backend (npm start dev server / desktop app). Absent in a plain web deployment.
 *
 * Every sentence this module can show a person comes from the modal strings table, read in the language the app is running
 * in: these errors surface inside Arabic dialogs (the build dialogs among them), and one English red line in the middle of
 * an Arabic panel reads as unfinished. The language is read at throw time from uiLangRuntime, because the throw happens
 * deep inside an await and the dialog that shows it may render later.
 */
import { makePK } from './modalStrings';
import { getUiLang } from './uiLangRuntime';

export class BackendError extends Error {}

export async function studioCall<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (typeof location !== 'undefined' && location.protocol === 'file:') {
    throw new BackendError(makePK(getUiLang())('bkNotAvailable'));
  }
  let res: Response;
  try {
    res = await fetch(`/__studio${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-studio-request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new BackendError(makePK(getUiLang())('bkNotReachable'));
  }
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new BackendError(makePK(getUiLang())('bkNotAvailable'));
  }
  if (!res.ok) throw new BackendError(json.error ?? makePK(getUiLang())('bkError', res.status));
  return json as T;
}

export async function backendAvailable(): Promise<boolean> {
  try {
    const r = await studioCall<{ backend?: boolean }>('GET', '/capabilities');
    return r.backend === true;
  } catch {
    return false;
  }
}

export interface GitAuth { linked: boolean; source: 'session' | 'saved' | 'gh-cli' | 'none'; deviceFlowAvailable: boolean }
export interface GitStatus { isRepo: boolean; branch?: string; remote?: string | null; changes?: string[]; ahead?: number }
export interface FolderEntry { folder: string; hasProject: boolean; isRepo: boolean }

export const git = {
  auth: () => studioCall<GitAuth>('GET', '/git/auth'),
  setToken: (token: string | null, remember: boolean) => studioCall<GitAuth>('POST', '/git/token', { token, remember }),
  deviceStart: () => studioCall<{ device_code: string; user_code: string; verification_uri: string; interval: number }>('POST', '/git/device/start'),
  devicePoll: (deviceCode: string) => studioCall<{ linked?: boolean; pending?: boolean }>('POST', '/git/device/poll', { deviceCode }),
  clone: (url: string, folder?: string) => studioCall<{ folder: string }>('POST', '/git/clone', { url, folder }),
  status: (folder: string) => studioCall<GitStatus>('GET', `/git/status?folder=${encodeURIComponent(folder)}`),
  commit: (folder: string, message: string) => studioCall<{ committed: boolean }>('POST', '/git/commit', { folder, message }),
  push: (folder: string) => studioCall<{ pushed: boolean }>('POST', '/git/push', { folder }),
  pull: (folder: string) => studioCall<{ pulled: boolean }>('POST', '/git/pull', { folder }),
};

export const folders = {
  list: () => studioCall<{ projects: FolderEntry[] }>('GET', '/projects').then((r) => r.projects),
  read: (folder: string) => studioCall<{ project: unknown }>('GET', `/project?folder=${encodeURIComponent(folder)}`).then((r) => r.project),
  save: (folder: string, project: unknown) => studioCall('POST', '/project', { folder, project }),
};
