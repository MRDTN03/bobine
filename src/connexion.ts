// Connexion Google (Google Identity Services). Le jeton dure environ 1 h, en lecture seule.
const PORTEE = "https://www.googleapis.com/auth/drive.readonly";
const CLE = "bobine-jeton";

const MESSAGES: Record<string, string> = {
  popup_failed_to_open: "La fenêtre Google a été bloquée. Autorise les fenêtres pop-up, puis réessaie.",
  popup_closed: "Connexion annulée.",
  access_denied: "Accès refusé. Il faut autoriser la lecture de Google Drive.",
};

interface Jeton { valeur: string; fin: number }

export class Connexion extends EventTarget {
  #client?: ClientJeton;
  #script: Promise<void> | null = null;
  #attentes: ((jeton: string) => void)[] = [];
  #jeton: Jeton | null = null;

  constructor(private readonly clientId: string) {
    super();
    try { this.#jeton = JSON.parse(localStorage.getItem(CLE) ?? "null") as Jeton | null; } catch {}
  }

  get valide(): boolean { return !!this.#jeton && Date.now() < this.#jeton.fin; }

  /** À appeler tôt : la fenêtre Google doit pouvoir s'ouvrir dès que l'on touche le bouton. */
  preparer(): Promise<void> {
    return this.#script ??= new Promise<void>((ok, non) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.onload = () => ok();
      s.onerror = () => { this.#script = null; s.remove(); non(new Error("Pas de connexion internet.")); };
      document.head.append(s);
    }).then(() => {
      this.#client = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: PORTEE,
        callback: r => this.#recevoir(r),
        error_callback: e => this.#echec(e.type),
      });
    });
  }

  /** Doit être appelé directement depuis un toucher, sinon le navigateur bloque la fenêtre. */
  async ouvrir(): Promise<void> {
    try {
      if (!this.#client) await this.preparer();
      const compte = localStorage.getItem("bobine-compte");
      this.#client?.requestAccessToken(compte ? { prompt: "", login_hint: compte } : {});
    } catch (e) { this.#echec("", e instanceof Error ? e.message : undefined); }
  }

  #recevoir(r: ReponseJeton): void {
    if (r.error) return this.#echec(r.error);
    if (!google.accounts.oauth2.hasGrantedAllScopes(r, PORTEE)) return this.#echec("access_denied");
    const jeton = this.#jeton = { valeur: r.access_token, fin: Date.now() + (Number(r.expires_in) - 60) * 1000 };
    localStorage.setItem(CLE, JSON.stringify(this.#jeton));
    this.#attentes.splice(0).forEach(ok => ok(jeton.valeur));
    this.dispatchEvent(new Event("connecte"));
  }

  #echec(type: string, texte?: string): void {
    this.dispatchEvent(new CustomEvent("echec", { detail: texte ?? MESSAGES[type] ?? "La connexion à Google a échoué." }));
  }

  /** Renvoie un jeton valide, en attendant que l'utilisateur se reconnecte si besoin. */
  jeton(signal?: AbortSignal): Promise<string> {
    if (this.#jeton && this.valide) return Promise.resolve(this.#jeton.valeur);
    this.dispatchEvent(new Event("besoin"));
    return new Promise<string>((ok, non) => {
      this.#attentes.push(ok);
      signal?.addEventListener("abort", () => non(signal.reason), { once: true });
    });
  }

  invalider(valeur: string): void {
    if (this.#jeton?.valeur !== valeur) return;
    this.#jeton = null;
    localStorage.removeItem(CLE);
  }

  oublier(): void {
    if (this.#jeton && "google" in globalThis) google.accounts.oauth2.revoke(this.#jeton.valeur, () => {});
    this.#jeton = null;
    localStorage.removeItem(CLE);
    localStorage.removeItem("bobine-compte");
  }
}
