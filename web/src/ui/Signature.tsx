// Signature horizontale : l'emblème (images/embleme.svg, exporté de Figma) et le nom, d'une seule
// couleur. L'emblème est un masque CSS : il prend la couleur du jeton --embleme (encre le jour,
// jaune lumière la nuit) sans modifier le fichier.

export function Signature() {
  return (
    <span className="signature">
      <span className="signature__embleme" aria-hidden="true" />
      <span className="signature__nom">balade béziers</span>
    </span>
  );
}
