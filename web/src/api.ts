import { DEFAULT_PROFILES } from './defaults';
import type { JigProject, Profiles } from './types';

export interface ProjectSummary {
  id: string;
  name: string;
  template?: boolean;
  updatedAt: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

export async function loadProfiles(): Promise<Profiles> {
  try {
    return await json<Profiles>(await fetch('/api/profiles'));
  } catch {
    return DEFAULT_PROFILES;
  }
}

export async function saveProfiles(profiles: Profiles): Promise<void> {
  await json(await fetch('/api/profiles', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profiles) }));
}

export async function listProjects(): Promise<ProjectSummary[]> {
  return json<ProjectSummary[]>(await fetch('/api/projects'));
}

export async function getProject(id: string): Promise<JigProject> {
  return json<JigProject>(await fetch(`/api/projects/${encodeURIComponent(id)}`));
}

export async function saveProject(id: string, project: JigProject): Promise<ProjectSummary> {
  return json<ProjectSummary>(
    await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(project) }),
  );
}

export async function deleteProject(id: string): Promise<void> {
  await json(await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}
