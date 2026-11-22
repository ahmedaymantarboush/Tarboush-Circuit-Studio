/// <reference types="vite/client" />

declare module 'virtual:workspace-projects' {
  export interface BundledWorkspaceProject {
    folder: string;
    tcsText: string;
    extraFiles: Record<string, string>;
  }
  export const workspaceProjects: BundledWorkspaceProject[];
}
