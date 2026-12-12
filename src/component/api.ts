export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...options,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
export function post<T>(path: string, data: unknown) {
  return api<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";
export const date = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export const size = (n: number) =>
  n < 1000
    ? `${n} B`
    : n < 1e6
      ? `${(n / 1000).toFixed(1)} KB`
      : `${(n / 1e6).toFixed(1)} MB`;
export interface Person {
  _id: string;
  name: string;
  role: string;
}
export interface Team {
  _id: string;
  name: string;
  members?: string[];
}
export interface Directory {
  people: Person[];
  teams: Team[];
}
export interface Row {
  id: string;
  filename: string;
  deleted: string | null;
  deletedBy: string | null;
  type?: string;
  size?: number;
  owner?: string;
  updated?: string;
}
export interface Detail {
  id: string;
  filename: string;
  type: string;
  created: string;
  owner: string;
  deleted: string | null;
  versions: {
    id: string;
    filename: string;
    by: string;
    at: string;
    size: number;
  }[];
  permissions: {
    manager: boolean;
    edit: boolean;
    share: boolean;
    read: boolean;
  };
  grants: { target: string; level: string }[];
  links: { id: string; version: string; expiry: string }[];
}
