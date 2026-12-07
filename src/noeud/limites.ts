// Limites de débit par pair (spec 8.2). Elles ne font jamais partie de la validité.

/** Fenêtre glissante : au plus `max` appels par `duree` ms et par clé. */
export class Limiteur {
  private readonly appels = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly duree: number,
  ) {}

  /** Renvoie null si l'appel passe, sinon le nombre de secondes à attendre (en-tête Retry-After). */
  essayer(cle: string, maintenant: number): number | null {
    const recents = (this.appels.get(cle) ?? []).filter((t) => t > maintenant - this.duree);
    if (recents.length >= this.max) {
      this.appels.set(cle, recents);
      return Math.max(1, Math.ceil((recents[0]! + this.duree - maintenant) / 1000));
    }
    recents.push(maintenant);
    this.appels.set(cle, recents);
    return null;
  }

  vider(): void {
    this.appels.clear();
  }
}
