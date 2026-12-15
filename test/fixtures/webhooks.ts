export const githubPush = {
  repository: { full_name: "example/notify" },
  ref: "refs/heads/main",
  commits: [{ id: "abc123" }],
  pusher: { name: "octocat" },
  compare: "https://example.com/compare/abc",
};

export const gitlabPush = {
  object_kind: "push",
  project: { path_with_namespace: "example/notify" },
  ref: "refs/heads/main",
  commits: [{ id: "abc123" }],
  user_name: "gitlab-user",
};

export const giteaPush = {
  repository: { full_name: "example/notify" },
  ref: "refs/heads/main",
  commits: [{ id: "abc123" }],
  pusher: { username: "gitea-user" },
  compare: "https://example.com/compare/abc",
};

export const droneBuild = {
  repo: { slug: "example/notify" },
  build: { number: 42, status: "success", branch: "main", link: "https://example.com/build/42" },
};

export const argoHealthy = {
  app: { metadata: { name: "notify-prod" }, status: { health: { status: "Healthy" }, sync: { status: "Synced" } } },
};

export const customMessage = {
  source: "custom-ci",
  title: "部署完成",
  content: "生产环境部署成功",
  level: "success",
};
