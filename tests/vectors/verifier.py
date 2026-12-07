"""Contrôle indépendant des cas au format commun (spec commune v1.1, 10.2).

Usage :  python tests/vectors/verifier.py [dossier]      (Python 3, bibliothèque standard seulement)

Réécrit en Python, sans rien reprendre du code TypeScript, les empreintes (2), les règles de validité
(3.1 et 3.2) et un nœud minimal qui rejoue les étapes de chaque cas « requete ». Ed25519 est la
vérification de référence de la RFC 8032 (section 6). Par défaut, contrôle le dossier de ce fichier ;
un autre dossier (celui du dépôt commun, par exemple) peut être donné en argument.
"""
import base64
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

# ---------- Ed25519 : vérification de référence (RFC 8032, 6) ----------

P = 2**255 - 19
Q = 2**252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, P - 2, P) % P
RACINE_M1 = pow(2, (P - 1) // 4, P)


def _ajouter(a, b):
    x = (a[1] - a[0]) * (b[1] - b[0]) % P
    y = (a[1] + a[0]) * (b[1] + b[0]) % P
    c = 2 * a[3] * b[3] * D % P
    d = 2 * a[2] * b[2] % P
    e, f, g, h = y - x, d - c, d + c, y + x
    return (e * f, g * h, f * g, e * h)


def _multiplier(s, pt):
    r = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            r = _ajouter(r, pt)
        pt = _ajouter(pt, pt)
        s >>= 1
    return r


def _egaux(a, b):
    return (a[0] * b[2] - b[0] * a[2]) % P == 0 and (a[1] * b[2] - b[1] * a[2]) % P == 0


def _x(y, signe):
    if y >= P:
        return None
    x2 = (y * y - 1) * pow(D * y * y + 1, P - 2, P)
    if x2 == 0:
        return None if signe else 0
    x = pow(x2, (P + 3) // 8, P)
    if (x * x - x2) % P:
        x = x * RACINE_M1 % P
    if (x * x - x2) % P:
        return None
    return P - x if (x & 1) != signe else x


def _point(octets):
    if len(octets) != 32:
        return None
    y = int.from_bytes(octets, "little")
    signe, y = y >> 255, y & ((1 << 255) - 1)
    x = _x(y, signe)
    return None if x is None else (x, y, 1, x * y % P)


_GY = 4 * pow(5, P - 2, P) % P
G = (_x(_GY, 0), _GY, 1, _x(_GY, 0) * _GY % P)


def ed25519_verifier(cle_publique, message, signature):
    a, r = _point(cle_publique), _point(signature[:32])
    if a is None or r is None or len(signature) != 64:
        return False
    s = int.from_bytes(signature[32:], "little")
    if s >= Q:
        return False
    h = int.from_bytes(hashlib.sha512(signature[:32] + cle_publique + message).digest(), "little") % Q
    return _egaux(_multiplier(s, G), _ajouter(r, _multiplier(h, a)))


# ---------- Empreintes (spec 2) et clés de test (10.1) ----------

ORDRE = ["noeud-a", "noeud-b", "noeud-c"]
CLES = {
    "noeud-a": "5bTCJXZw1DH2Dt/gc6q7I3azTjFG1HvkqFYZtrkYa4c=",
    "noeud-b": "YEC7uOIARLnYMok+dtOkwb7wwfECNHtipPzsIFqQM0g=",
    "noeud-c": "BE9363BJ5YM3PQ6iQI9srAtza72zGwqu09g9gb2614U=",
}


def sha(texte):
    return hashlib.sha256(texte.encode("utf-8")).hexdigest()


def id_message(m):
    return sha(f"v1|message|{m['node']}|{m['timestamp']}|{sha(m['content'])}")


def hash_bloc(b):
    return sha(f"v1|block|{b['index']}|{b['timestamp']}|{b['previous_hash']}|{b['producer']}|{b['messages_hash']}")


def signature_ok(noeud, texte, signature):
    try:
        sig = base64.b64decode(signature, validate=True)
    except ValueError:
        return False
    return ed25519_verifier(base64.b64decode(CLES[noeud]), texte.encode("ascii"), sig)


ZERO = {"version": 1, "index": 0, "timestamp": 1796083200000, "previous_hash": "0" * 64,
        "producer": "genesis", "messages": [], "messages_hash": sha(""), "signature": ""}
ZERO["hash"] = hash_bloc(ZERO)

# Message de 2.1 et bloc 1 de 2.2, recopiés de la spec.
MESSAGE_21 = {"version": 1, "id": "b3bca9b7e87d09c8e6754051d2ec82ce06a3107ebf2f401e6e8945283e71192e",
              "node": "noeud-a", "timestamp": 1796889603000, "content": "Il pleut sur Béziers ce matin.",
              "signature": "MDaU5p5ra2cUCfZuZeLzwTu/pAZQEmYH/AGL1c9fv0jQM9GdFIShIfxFq6Kx8ZtVU4+zLMM2++mKECqsdrRhDg=="}
BLOC_1 = {"version": 1, "index": 1, "timestamp": 1796889610000, "previous_hash": ZERO["hash"],
          "producer": "noeud-a", "messages": [MESSAGE_21],
          "messages_hash": "4960c0f56cd9d1c72f0cd9788cb50d3ddf89623a8bd6fe6fa4d86d2772d85cab",
          "hash": "7c8f7209446cda42875929688c6e65510decac8e0119d7cdc7ddf2b5ed5bc6be",
          "signature": "i8Ahb43JUK56FnatEVe4e4lAEkvmMPOLJzBUhbpvS5YNUk4QlwlJpwweuKtpdC+Mzk/xC4RjE3CYMt4Z+FJsDw=="}

# ---------- Règles de validité (3.1, 3.2) ----------

INTERDITS = set(range(0x20)) | set(range(0x7F, 0xA0)) | {0x2028, 0x2029, 0xFEFF} | set(range(0xD800, 0xE000))
ESPACES = {0x20, 0xA0, 0x1680, *range(0x2000, 0x200B), 0x202F, 0x205F, 0x3000}
HEX64 = re.compile(r"^[0-9a-f]{64}$")
SIG88 = re.compile(r"^[A-Za-z0-9+/]{86}==$")


def entier(x):
    return type(x) is int


def message_invalide(m, heure=None):
    """Règles 3.1.1 à 3.1.5, puis la fenêtre de 60 s (3.1.7) si `heure` est donnée."""
    if (not isinstance(m, dict) or set(m) != {"version", "id", "node", "timestamp", "content", "signature"}
            or m["version"] != 1 or not entier(m["timestamp"]) or not isinstance(m["content"], str)
            or not isinstance(m["node"], str) or not isinstance(m["id"], str) or not HEX64.match(m["id"])
            or not isinstance(m["signature"], str) or not SIG88.match(m["signature"])):
        return "MESSAGE_FORMAT"
    c = m["content"]  # len() compte les points de code
    if not 1 <= len(c) <= 280 or any(ord(x) in INTERDITS for x in c) or ord(c[0]) in ESPACES or ord(c[-1]) in ESPACES:
        return "MESSAGE_LIMITS"
    if m["node"] not in CLES:
        return "UNKNOWN_NODE"
    if id_message(m) != m["id"]:
        return "BAD_ID"
    if not signature_ok(m["node"], m["id"], m["signature"]):
        return "BAD_SIGNATURE"
    if heure is not None and abs(m["timestamp"] - heure) >= 60000:
        return "BAD_TIMESTAMP"
    return None


def bloc_invalide(b, prec, heure, deja_vus):
    """Règles 3.2.1 à 3.2.10, dans l'ordre, pour un bloc reçu par POST /blocks."""
    champs = {"version", "index", "timestamp", "previous_hash", "producer", "messages", "messages_hash", "hash", "signature"}
    if not isinstance(b, dict) or set(b) != champs or b["version"] != 1 or not entier(b["index"]) or not entier(b["timestamp"]):
        return "BLOCK_FORMAT"
    if b["index"] != prec["index"] + 1 or b["previous_hash"] != prec["hash"]:
        return "BAD_LINK"
    if hash_bloc(b) != b["hash"]:
        return "BAD_HASH"
    if b["producer"] != ORDRE[(b["timestamp"] // 20000) % 3]:
        return "WRONG_PRODUCER"
    if b["timestamp"] // 20000 <= prec["timestamp"] // 20000:
        return "BAD_TIMESTAMP"
    if not signature_ok(b["producer"], b["hash"], b["signature"]):
        return "BAD_SIGNATURE"
    ms = b["messages"]
    ordre = [(m["timestamp"], m["id"]) for m in ms]
    if (not 1 <= len(ms) <= 50 or any(ordre[i] >= ordre[i + 1] for i in range(len(ordre) - 1))
            or sha(",".join(m["id"] for m in ms)) != b["messages_hash"]):
        return "BAD_MESSAGES"
    for m in ms:
        e = message_invalide(m)
        if e:
            return e
        if m["id"] in deja_vus:
            return "DUPLICATE"
    if b["timestamp"] - heure > 5000 or heure - b["timestamp"] > 30000:
        return "BAD_TIMESTAMP"
    if b["producer"] == prec["producer"]:
        return "SAME_PRODUCER"
    return None


# ---------- Un nœud minimal qui rejoue les étapes ----------

def statut_http(code):
    return 400 if code in ("MESSAGE_FORMAT", "BLOCK_FORMAT") else 409 if code == "BAD_LINK" else 422


class Noeud:
    def __init__(self, chaine, file, heure):
        self.chaine, self.file, self.heure, self.recus = list(chaine), {m["id"]: m for m in file}, heure, 0

    def ids(self):
        return {m["id"] for b in self.chaine for m in b["messages"]}

    def requete(self, methode, chemin, corps):
        tete = self.chaine[-1]
        if methode == "GET" and chemin == "/api/v1/status":
            return 200, {"height": tete["index"], "tip_hash": tete["hash"], "queue_size": len(self.file)}
        if chemin == "/api/v1/messages":
            self.recus += 1
            if self.recus > 40:  # 8.2 : 40 messages par minute et par pair, avant la validité (6.2)
                return 429, {"error": "RATE_LIMIT"}
            e = message_invalide(corps, self.heure)
            if e:
                return statut_http(e), {"error": e}
            if corps["id"] in self.file or corps["id"] in self.ids():
                return 200, {"status": "known"}
            self.file[corps["id"]] = corps
            return 201, {"status": "accepted"}
        if chemin == "/api/v1/blocks":
            if isinstance(corps, dict) and corps.get("hash") == tete["hash"]:
                return 200, {"status": "known"}
            e = bloc_invalide(corps, tete, self.heure, self.ids())
            if e:
                return statut_http(e), {"error": e}
            self.chaine.append(corps)
            return 201, {"status": "accepted"}
        raise ValueError(f"route non simulée : {methode} {chemin}")


# ---------- Contrôle des cas ----------

echecs = 0


def verifier(nom, juste, detail=""):
    global echecs
    echecs += not juste
    print(f"  {'ok   ' if juste else 'ÉCHEC'}  {nom}{'' if juste else f' ({detail})'}")


def main(dossier):
    print("Références :")
    verifier("bloc zéro d'essai 9af1db54…", ZERO["hash"] == "9af1db54d0c85ea360676841bb029ce5371987373ad199f80ba7d3f5ba652b08")
    verifier("message de 2.1 valide", message_invalide(MESSAGE_21) is None)
    verifier("bloc 1 de 2.2 valide après le bloc zéro", bloc_invalide(BLOC_1, ZERO, 1796889615000, set()) is None)
    faux = dict(MESSAGE_21, signature=BLOC_1["signature"])
    verifier("une autre signature est refusée", message_invalide(faux) == "BAD_SIGNATURE")

    chaines = {"genese": [ZERO], "genese+bloc1": [ZERO, BLOC_1]}
    fichier_chaines = dossier / "chaines.json"
    if fichier_chaines.exists():
        chaines.update(json.loads(fichier_chaines.read_text(encoding="utf-8"))["chaines"])

    for f in sorted(dossier.glob("cas-*.json")):
        c = json.loads(f.read_text(encoding="utf-8"))
        print(f"Cas {c['numero']} ({c['type']}) : {c['nom']}")
        noms = [v for k, v in c["etat_initial"].items() if k.startswith("chaine") and isinstance(v, str)]
        verifier("chaîne(s) de départ connue(s)", noms and all(n in chaines for n in noms), ", ".join(noms))
        if "calcul" in c:
            k = c["calcul"]
            verifier("octets UTF-8 du contenu", k["entree"]["content"].encode("utf-8").hex() == k["content_utf8_hex"])
            verifier("texte canonique", k["texte_canonique"] == f"v1|message|{k['entree']['node']}|{k['entree']['timestamp']}|{sha(k['entree']['content'])}")
            verifier("id", id_message(k["entree"]) == k["id"])
        if "valeurs" in c:
            b = c["etapes"][0]["requete"]["corps"]
            verifier("ordre des id, messages_hash et hash", [m["id"] for m in b["messages"]] == c["valeurs"]["ordre_des_id"]
                     and sha(",".join(c["valeurs"]["ordre_des_id"])) == c["valeurs"]["messages_hash"] == b["messages_hash"]
                     and hash_bloc(b) == c["valeurs"]["hash"])
        if "mesures" in c and "id_si_nfc" in c["mesures"]:
            m = c["etapes"][0]["requete"]["corps"]
            verifier("contenu pas en NFC", unicodedata.normalize("NFC", m["content"]) != m["content"])
            verifier("id calculé sur les octets reçus", id_message(m) == c["mesures"]["id_recu"] != c["mesures"]["id_si_nfc"])
        if c["type"] == "scenario" or not all(isinstance(e, dict) and "requete" in e for e in c["etapes"]):
            verifier("étapes écrites pour un essai en direct", all(isinstance(e, (str, dict)) for e in c["etapes"]))
            continue
        if c["etat_initial"].get("etat_du_noeud") == "SYNCING":
            print("  (SYNCING : 503 avant toute autre règle, non simulé ici)")
            continue
        noeud = Noeud(chaines[c["etat_initial"]["chaine"]], c["etat_initial"].get("file_d_attente", []),
                      c["etat_initial"].get("heure_du_noeud", 1796889615000))
        resultats = []
        for i, e in enumerate(c["etapes"], 1):
            noeud.heure = e.get("heure_du_noeud", noeud.heure)
            q = e["requete"]
            corps = json.loads(q["corps_brut"]) if "corps_brut" in q else q.get("corps")
            statut, rep = noeud.requete(q["methode"], q["chemin"], corps)
            attendu = e["attendu"]
            ecarts = [k for k, v in attendu.items()
                      if (statut if k == "statut" else rep.get(k)) != v]
            resultats.append((i, statut, rep.get("error", ""), ecarts))
        mauvais = [r for r in resultats if r[3]]
        detail = "; ".join(f"étape {i} : {s} {err}, écart sur {', '.join(x)}" for i, s, err, x in mauvais)
        verifier(f"{len(resultats)} étape(s) rejouée(s) avec le résultat attendu", not mauvais, detail)


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent)
    print(f"\n{'Tout est juste.' if echecs == 0 else f'{echecs} échec(s).'}")
    sys.exit(1 if echecs else 0)
