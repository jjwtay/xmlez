/** Requests to the REST API of GitHub for one repository. */

/** Sends a request for a path below `repos/<owner>/<repository>/`, and gives the parsed answer. */
export type Request = (method: "GET" | "POST", path: string, body?: object) => Promise<unknown>;

const PAGE_SIZE = 100;

export function requestFor(repository: string, token: string): Request {
  return async (method, path, body) => {
    const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    }
    return response.json();
  };
}

/** Every entry of a list that GitHub gives in pages. */
export async function readAll<Entry>(request: Request, path: string): Promise<readonly Entry[]> {
  const entries: Entry[] = [];
  const separator = path.includes("?") ? "&" : "?";
  for (let page = 1; ; page += 1) {
    const url = `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`;
    const next = (await request("GET", url)) as readonly Entry[];
    entries.push(...next);
    if (next.length < PAGE_SIZE) {
      return entries;
    }
  }
}
