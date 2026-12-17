/**
 * Build script that fetches CS2 crate and skin data from ByMykel/CSGO-API
 * and outputs compact JSON datasets to public/data/cases.json and public/data/capsules.json.
 *
 * Usage: node scripts/build-data.mjs
 */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const API_BASE = "https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en";
const CRATES_URL = `${API_BASE}/crates.json`;
const SKINS_URL = `${API_BASE}/skins.json`;

// Common Steam Economy CDN prefix stripped from image URLs to reduce JSON size.
// Fastly mirror is used for serving because Akamai can time out in some regions.
const STEAM_IMG_PREFIX = "https://community.akamai.steamstatic.com/economy/image/";
const SERVE_IMG_PREFIX = "https://community.fastly.steamstatic.com/economy/image/";

const OUT_DIR = path.resolve(process.cwd(), "public", "data");

/**
 * Strip the common Steam CDN prefix (and any existing size suffix) from an image URL.
 */
function compactImage(url) {
  if (!url || typeof url !== "string") return "";
  if (url.startsWith(STEAM_IMG_PREFIX)) {
    // Remove prefix and any trailing size suffix like /256fx192f
    return url.slice(STEAM_IMG_PREFIX.length).replace(/\/\d+fx\d+f$/, "");
  }
  return url;
}

/**
 * Normalize weapon case rarity labels to canonical CS2 grade names.
 */
function normalizeCaseRarity(rarityName) {
  if (!rarityName) return "Mil-Spec Grade";
  const r = rarityName.toLowerCase();
  if (r.includes("mil-spec")) return "Mil-Spec Grade";
  if (r.includes("restricted")) return "Restricted";
  if (r.includes("classified")) return "Classified";
  if (r.includes("covert")) return "Covert";
  if (r.includes("extraordinary") || r.includes("contraband")) return "Covert";
  return rarityName;
}

/**
 * Normalize capsule rarity labels to canonical CS2 capsule grade names.
 */
function normalizeCapsuleRarity(rarityName) {
  if (!rarityName) return "High Grade";
  const r = rarityName.toLowerCase();
  if (r.includes("high grade")) return "High Grade";
  if (r.includes("remarkable")) return "Remarkable";
  if (r.includes("exotic")) return "Exotic";
  if (r.includes("extraordinary")) return "Extraordinary";
  return rarityName;
}

/**
 * Build fast lookup indexes from skins.json by id and normalized name.
 */
function indexSkins(skins) {
  const byId = new Map();
  const byName = new Map();

  for (const skin of skins) {
    if (skin.id) byId.set(skin.id, skin);
    if (skin.name) {
      byName.set(skin.name, skin);
      byName.set(skin.name.replace(/^★\s*/, ""), skin);
    }
  }

  return { byId, byName };
}

/**
 * Enrich a crate item with skin metadata (StatTrak, float range, collection).
 */
function mapCaseSkin(item, skinIndex, fallbackCollection, isRare = false) {
  const skin =
    skinIndex.byId.get(item.id) ||
    skinIndex.byName.get(item.name) ||
    skinIndex.byName.get((item.name || "").replace(/^★\s*/, ""));

  const minFloat = skin && typeof skin.min_float === "number" ? skin.min_float : null;
  const maxFloat = skin && typeof skin.max_float === "number" ? skin.max_float : null;
  const stattrak = Boolean(skin?.stattrak);

  // Vanilla knives have no "|" separator in their name and null float bounds
  const isVanilla =
    isRare &&
    (minFloat === null || maxFloat === null) &&
    !(item.name || "").includes("|");

  const collection =
    skin?.collections?.[0]?.name || fallbackCollection || "";

  return {
    id: item.id,
    name: item.name,
    rarity: isRare ? "Rare Special" : normalizeCaseRarity(item.rarity?.name),
    stattrak,
    minFloat: isVanilla ? null : minFloat ?? 0.0,
    maxFloat: isVanilla ? null : maxFloat ?? 1.0,
    ...(collection ? { collection } : {}),
    img: compactImage(item.image || skin?.image),
  };
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function main() {
  console.log("Fetching crates.json and skins.json from ByMykel/CSGO-API...");
  const [crates, skins] = await Promise.all([
    fetchJson(CRATES_URL),
    fetchJson(SKINS_URL),
  ]);

  const skinIndex = indexSkins(skins);

  const specials = {};
  const signatureToSpecialKey = new Map();
  let specialCounter = 0;

  const cases = [];
  const capsules = [];

  for (const crate of crates) {
    const type = crate.type || "";
    const contains = Array.isArray(crate.contains) ? crate.contains : [];
    const containsRare = Array.isArray(crate.contains_rare) ? crate.contains_rare : [];

    if (contains.length === 0) continue;

    // 1. Weapon Cases
    if (type === "Case" || type === "Weapon Case") {
      const fallbackCollection = crate.name
        ? crate.name.replace(/\s*(Weapon\s*)?Case$/i, " Collection")
        : "";

      const items = contains.map((item) =>
        mapCaseSkin(item, skinIndex, fallbackCollection, false)
      );

      let specialKey = null;
      if (containsRare.length > 0) {
        const rareItems = containsRare.map((item) =>
          mapCaseSkin(item, skinIndex, fallbackCollection, true)
        );
        // Deduplicate identical knife/glove pools across cases
        const sigSource = rareItems
          .map((r) => `${r.id}:${r.name}`)
          .sort()
          .join("|");
        const sig = crypto.createHash("sha1").update(sigSource).digest("hex");

        if (signatureToSpecialKey.has(sig)) {
          specialKey = signatureToSpecialKey.get(sig);
        } else {
          specialKey = `s${specialCounter++}`;
          signatureToSpecialKey.set(sig, specialKey);
          specials[specialKey] = rareItems;
        }
      }

      cases.push({
        id: crate.id,
        name: crate.name,
        img: compactImage(crate.image),
        specialKey,
        items,
      });
      continue;
    }

    // 2. Sticker and Patch Capsules
    const isStickerOrPatchCapsule =
      type === "Sticker Capsule" ||
      type === "Autograph Capsule" ||
      type === "Patch Capsule" ||
      type === "Patch" ||
      (/sticker|patch/i.test(type) && /capsule|pack/i.test(type));

    if (isStickerOrPatchCapsule) {
      const validCapsuleGrades = new Set([
        "High Grade",
        "Remarkable",
        "Exotic",
        "Extraordinary",
      ]);

      const items = contains
        .map((item) => ({
          id: item.id,
          name: item.name,
          rarity: normalizeCapsuleRarity(item.rarity?.name),
          img: compactImage(item.image),
        }))
        .filter((item) => validCapsuleGrades.has(item.rarity));

      if (items.length === 0) continue;

      capsules.push({
        id: crate.id,
        name: crate.name,
        type,
        img: compactImage(crate.image),
        items,
      });
    }
  }

  await fs.mkdir(OUT_DIR, { recursive: true });

  const casesPayload = {
    imgPrefix: SERVE_IMG_PREFIX,
    specials,
    cases,
  };

  const capsulesPayload = {
    imgPrefix: SERVE_IMG_PREFIX,
    capsules,
  };

  const casesPath = path.join(OUT_DIR, "cases.json");
  const capsulesPath = path.join(OUT_DIR, "capsules.json");

  await Promise.all([
    fs.writeFile(casesPath, JSON.stringify(casesPayload)),
    fs.writeFile(capsulesPath, JSON.stringify(capsulesPayload)),
  ]);

  const casesStat = await fs.stat(casesPath);
  const capsulesStat = await fs.stat(capsulesPath);

  console.log(
    `Generated ${cases.length} cases (${Object.keys(specials).length} unique special pools) -> public/data/cases.json (${(casesStat.size / 1024).toFixed(1)} KB)`
  );
  console.log(
    `Generated ${capsules.length} capsules -> public/data/capsules.json (${(capsulesStat.size / 1024).toFixed(1)} KB)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
