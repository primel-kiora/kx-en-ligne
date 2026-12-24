// Fil d'exécution de l'éditeur en ligne : K(x) tourne ici, à part de la page.
// La page reste réactive, et le bouton « Arrêter » peut couper ce fil (boucle infinie).
//
// Messages reçus : {id, action: "lancer"|"formater"|"vérifier"|"raconter", code, entrees, nom}
// Messages envoyés : {type: "pret"|"ligne"|"fin"|"erreur_chargement", ...}

// C'est un fil de type « module » : Pyodide se charge avec import (méthode moderne).
// Si le site contient sa propre copie de Pyodide (py -m kx.construire_en_ligne --pyodide),
// on l'utilise : aucun service extérieur. Sinon, on le prend sur le CDN jsdelivr.
const CDN = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const LOCAL = new URL("pyodide/", self.location.href).href;

let pret = null;

async function choisirPyodide() {
  try {
    const r = await fetch(LOCAL + "pyodide.mjs", { method: "HEAD" });
    if (r.ok) return LOCAL;
  } catch { /* pas de copie locale */ }
  return CDN;
}

async function charger() {
  const PYODIDE = await choisirPyodide();
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  const pyodide = await loadPyodide({ indexURL: PYODIDE });
  // SQLite (module base) : inclus dans les versions récentes de Pyodide, paquet à part dans
  // les anciennes. S'il manque, seul le module base sera indisponible.
  try {
    pyodide.runPython("import sqlite3");
  } catch {
    try { await pyodide.loadPackage("sqlite3"); } catch { /* le reste de K(x) marche quand même */ }
  }
  // K(x) lui-même, et les fichiers des exemples, dans une archive construite par
  // « py -m kx.construire_en_ligne ».
  const reponse = await fetch("kx.zip", { cache: "no-cache" });
  if (!reponse.ok) throw new Error("kx.zip introuvable (lance : py -m kx.construire_en_ligne)");
  pyodide.unpackArchive(await reponse.arrayBuffer(), "zip", { extractDir: "/" });
  pyodide.runPython(`
import sys, os
sys.path.insert(0, "/")
os.makedirs("/kx-programmes", exist_ok=True)
os.chdir("/kx-programmes")
import kx.navigateur as pont
`);
  return pyodide;
}

pret = charger().then(
  (pyodide) => {
    postMessage({ type: "pret", version: pyodide.runPython("pont.version()") });
    return pyodide;
  },
  (erreur) => {
    postMessage({ type: "erreur_chargement", message: String(erreur) });
    throw erreur;
  }
);

onmessage = async (evenement) => {
  const { id, action, code, entrees, nom, moteur } = evenement.data;
  const pyodide = await pret;
  const pont = pyodide.globals.get("pont");
  let resultat;
  try {
    if (action === "lancer") {
      // Chaque ligne affichée est envoyée tout de suite à la page.
      const ecrire = (texte, retour) => postMessage({ type: "ligne", texte, retour });
      resultat = pont.lancer(code, entrees || "", ecrire, moteur || "traduction", nom || "programme.kx");
    } else if (action === "formater") {
      resultat = pont.formater(code);
    } else if (action === "vérifier") {
      resultat = pont.verifier(code);
    } else if (action === "raconter") {
      resultat = pont.raconter(code, nom || null);
    }
    const valeur = resultat.toJs({ dict_converter: Object.fromEntries });
    resultat.destroy();
    postMessage({ type: "fin", id, resultat: valeur });
  } catch (erreur) {
    postMessage({ type: "fin", id, resultat: { erreurs: "Problème interne de l'éditeur : " + erreur, code: 1 } });
  } finally {
    pont.destroy();
  }
};
