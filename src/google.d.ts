// Partie de Google Identity Services utilisée par l'appli.
interface ReponseJeton { access_token: string; expires_in: number | string; error?: string }
interface ClientJeton { requestAccessToken(options?: { prompt?: string; login_hint?: string }): void }
declare const google: { accounts: { oauth2: {
  initTokenClient(c: { client_id: string; scope: string; callback(r: ReponseJeton): void; error_callback(e: { type: string }): void }): ClientJeton;
  hasGrantedAllScopes(r: ReponseJeton, portee: string): boolean;
  revoke(jeton: string, fini: () => void): void;
} } };
