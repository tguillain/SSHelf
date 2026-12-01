export type Snippet = {
  id: string;
  name: string;
  command: string;
};

export type SnippetRequest = {
  sessionId: string;
  command: string;
  run: boolean;
  nonce: number;
};
