"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue } from "framer-motion";
import Skin3DModal from "./Skin3DModal";

// ============================================================================
// SIMULATION & UI CONSTANTS
// ============================================================================
const DEFAULT_IMG_PREFIX = "https://community.fastly.steamstatic.com/economy/image/";
const FALLBACK_IMG_PREFIX = "https://community.cloudflare.steamstatic.com/economy/image/";
const AKAMAI_IMG_PREFIX = "https://community.akamai.steamstatic.com/economy/image/";
const STATTRAK_CHANCE = 0.1; // 10% chance when skin supports StatTrak
const SPIN_DURATION_SEC = 6;
const SPIN_EASE = [0.1, 0.7, 0.1, 1];
const STRIP_LENGTH = 60;
const WINNER_INDEX = 48;

const CARD_WIDTH = 144;
const CARD_GAP = 8;
const CARD_STEP = CARD_WIDTH + CARD_GAP;
const CARD_HEIGHT = 128;
const INITIAL_OFFSET_CARDS = 4;
const INITIAL_STRIP_X = -(INITIAL_OFFSET_CARDS * CARD_STEP + CARD_WIDTH / 2);

const HISTORY_LIMIT = 10;
const INVENTORY_STORAGE_KEY = "cs2_opencase_inventory_v1";
const SPECIALS_PAGE_SIZE = 24;
const CRAFT_REQUIRED_COUNT = 10;

// Uniform Trade-Up Craft progression (10 lower-tier items -> 1 higher-tier item)
const CRAFT_TIERS = {
  "Mil-Spec Grade": { next: "Restricted", label: "Ko'k (Mil-Spec) -> Epik (Restricted)" },
  Restricted: { next: "Classified", label: "Epik (Restricted) -> Legendarniy (Classified)" },
  Classified: { next: "Covert", label: "Legendarniy (Classified) -> Qizil (Covert)" },
  Covert: { next: "Rare Special", label: "Qizil (Covert) -> Oltin (Knife / Gloves)" },
  "High Grade": { next: "Remarkable", label: "High Grade -> Remarkable" },
  Remarkable: { next: "Exotic", label: "Remarkable -> Exotic" },
  Exotic: { next: "Extraordinary", label: "Exotic -> Extraordinary" },
};

// Real CS2 Weapon Case probabilities & display metadata
const CASE_GRADES = [
  { key: "Mil-Spec Grade", label: "Mil-Spec", weight: 79.92, color: "#4b69ff" },
  { key: "Restricted", label: "Restricted", weight: 15.98, color: "#8847ff" },
  { key: "Classified", label: "Classified", weight: 3.2, color: "#d32ce6" },
  { key: "Covert", label: "Covert", weight: 0.64, color: "#eb4b4b" },
  { key: "Rare Special", label: "Rare Special (Knife / Gloves)", weight: 0.26, color: "#ffd700" },
];

// Real CS2 Sticker / Patch Capsule probabilities & display metadata
const CAPSULE_GRADES = [
  { key: "High Grade", label: "High Grade", weight: 80.0, color: "#4b69ff" },
  { key: "Remarkable", label: "Remarkable", weight: 16.0, color: "#8847ff" },
  { key: "Exotic", label: "Exotic", weight: 3.2, color: "#d32ce6" },
  { key: "Extraordinary", label: "Extraordinary", weight: 0.64, color: "#eb4b4b" },
];

const RARITY_COLOR_MAP = Object.fromEntries(
  [...CASE_GRADES, ...CAPSULE_GRADES].map((g) => [g.key, g.color])
);

const WEAR_THRESHOLDS = [
  { max: 0.07, name: "Factory New", short: "FN" },
  { max: 0.15, name: "Minimal Wear", short: "MW" },
  { max: 0.38, name: "Field-Tested", short: "FT" },
  { max: 0.45, name: "Well-Worn", short: "WW" },
  { max: Infinity, name: "Battle-Scarred", short: "BS" },
];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================
function normalizeImgPrefix(prefix) {
  if (!prefix || prefix === AKAMAI_IMG_PREFIX) return DEFAULT_IMG_PREFIX;
  return prefix;
}

function buildImageUrl(prefix, imgPath, size = "256fx192f") {
  if (!imgPath) return "";
  if (imgPath.startsWith("http://") || imgPath.startsWith("https://")) {
    return imgPath;
  }
  const base = normalizeImgPrefix(prefix);
  return `${base}${imgPath}/${size}`;
}

function handleImgError(e) {
  const img = e.currentTarget;
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = "1";
  if (img.src.startsWith(DEFAULT_IMG_PREFIX)) {
    img.src = FALLBACK_IMG_PREFIX + img.src.slice(DEFAULT_IMG_PREFIX.length);
  }
}

function getWearFromFloat(floatVal) {
  if (floatVal === null || floatVal === undefined) return null;
  for (const tier of WEAR_THRESHOLDS) {
    if (floatVal < tier.max) return tier;
  }
  return WEAR_THRESHOLDS[WEAR_THRESHOLDS.length - 1];
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getSpecialTypeLabel(item) {
  const name = item?.name || "";
  if (/\b(gloves|wraps)\b/i.test(name)) return "Gloves";
  return name.split("|")[0].replace(/^★\s*/, "").trim() || "Knife";
}

/**
 * Build a crafted higher-tier item from 10 input inventory items.
 */
function craftUpgradeDrop(inputItems, casesData, capsulesData, allSpecials) {
  if (!Array.isArray(inputItems) || inputItems.length !== CRAFT_REQUIRED_COUNT) return null;
  const inputRarity = inputItems[0]?.rarity;
  const tier = CRAFT_TIERS[inputRarity];
  if (!tier) return null;

  const targetRarity = tier.next;
  const isCapsuleInput = inputItems[0]?.containerType === "capsule";

  if (targetRarity === "Rare Special") {
    if (!allSpecials || allSpecials.length === 0) return null;
    const baseItem = pickRandom(allSpecials);
    const hasFloat =
      typeof baseItem.minFloat === "number" && typeof baseItem.maxFloat === "number";
    const floatValue = hasFloat
      ? baseItem.minFloat + Math.random() * (baseItem.maxFloat - baseItem.minFloat)
      : null;
    const statTrakInputs = inputItems.filter((i) => i.isStatTrak).length;
    const isStatTrak =
      Boolean(baseItem.stattrak) && Math.random() < statTrakInputs / CRAFT_REQUIRED_COUNT;

    return {
      ...baseItem,
      rarity: "Rare Special",
      isStatTrak,
      floatValue,
      wear: floatValue !== null ? getWearFromFloat(floatValue) : null,
      containerName: "Trade-Up Craft",
      containerType: "case",
      crafted: true,
      openedAt: new Date().toISOString(),
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
  }

  const containers = isCapsuleInput
    ? capsulesData?.capsules || []
    : casesData?.cases || [];

  const byContainer = new Map();
  const byCollection = new Map();
  const allTargets = [];

  for (const container of containers) {
    for (const item of container.items || []) {
      if (item.rarity !== targetRarity) continue;
      allTargets.push(item);
      if (!byContainer.has(container.name)) byContainer.set(container.name, []);
      byContainer.get(container.name).push(item);
      if (item.collection) {
        if (!byCollection.has(item.collection)) byCollection.set(item.collection, []);
        byCollection.get(item.collection).push(item);
      }
    }
  }

  // Weight output pool by each input item's collection/container (CS2 Trade-Up rule)
  const weightedPool = [];
  for (const input of inputItems) {
    const matches =
      (input.collection && byCollection.get(input.collection)) ||
      (input.containerName && byContainer.get(input.containerName)) ||
      [];
    for (const candidate of matches) {
      weightedPool.push(candidate);
    }
  }

  const finalPool = weightedPool.length > 0 ? weightedPool : allTargets;
  if (finalPool.length === 0) return null;

  const baseItem = pickRandom(finalPool);
  if (isCapsuleInput) {
    return {
      ...baseItem,
      rarity: targetRarity,
      isStatTrak: false,
      floatValue: null,
      wear: null,
      containerName: "Trade-Up Craft",
      containerType: "capsule",
      crafted: true,
      openedAt: new Date().toISOString(),
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
  }

  const floatRatios = inputItems
    .map((i) => {
      if (
        typeof i.floatValue === "number" &&
        typeof i.minFloat === "number" &&
        typeof i.maxFloat === "number" &&
        i.maxFloat > i.minFloat
      ) {
        return Math.min(1, Math.max(0, (i.floatValue - i.minFloat) / (i.maxFloat - i.minFloat)));
      }
      if (typeof i.floatValue === "number") {
        return Math.min(1, Math.max(0, i.floatValue));
      }
      return null;
    })
    .filter((v) => v !== null);

  const avgRatio =
    floatRatios.length > 0
      ? floatRatios.reduce((sum, v) => sum + v, 0) / floatRatios.length
      : Math.random();

  const hasFloat =
    typeof baseItem.minFloat === "number" && typeof baseItem.maxFloat === "number";
  const floatValue = hasFloat
    ? baseItem.minFloat + avgRatio * (baseItem.maxFloat - baseItem.minFloat)
    : null;

  const statTrakInputs = inputItems.filter((i) => i.isStatTrak).length;
  const isStatTrak =
    Boolean(baseItem.stattrak) && Math.random() < statTrakInputs / CRAFT_REQUIRED_COUNT;

  return {
    ...baseItem,
    rarity: targetRarity,
    isStatTrak,
    floatValue,
    wear: floatValue !== null ? getWearFromFloat(floatValue) : null,
    containerName: "Trade-Up Craft",
    containerType: "case",
    crafted: true,
    openedAt: new Date().toISOString(),
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

/**
 * Safely read persisted inventory items from localStorage.
 */
function loadInventoryFromStorage() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(INVENTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry) => entry && typeof entry === "object" && entry.name)
      : [];
  } catch {
    return [];
  }
}

/**
 * Safely persist inventory items to localStorage.
 */
function saveInventoryToStorage(items) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Pick a grade by CS2 weights using only grades that exist in this container,
 * then pick a random item inside that grade.
 */
function rollContainerItem(poolByGrade, grades) {
  const availableGrades = grades.filter(
    (g) => Array.isArray(poolByGrade[g.key]) && poolByGrade[g.key].length > 0
  );

  if (availableGrades.length === 0) return null;

  const totalWeight = availableGrades.reduce((sum, g) => sum + g.weight, 0);
  let roll = Math.random() * totalWeight;
  let chosenGrade = availableGrades[availableGrades.length - 1];

  for (const grade of availableGrades) {
    if (roll < grade.weight) {
      chosenGrade = grade;
      break;
    }
    roll -= grade.weight;
  }

  const item = pickRandom(poolByGrade[chosenGrade.key]);
  return { ...item, rarity: chosenGrade.key };
}

/**
 * Build a complete drop result with StatTrak™, float, and wear condition.
 */
function rollDrop(poolByGrade, grades, isCase) {
  const baseItem = rollContainerItem(poolByGrade, grades);
  if (!baseItem) return null;

  if (!isCase) {
    return {
      ...baseItem,
      isStatTrak: false,
      floatValue: null,
      wear: null,
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
  }

  const isStatTrak = Boolean(baseItem.stattrak) && Math.random() < STATTRAK_CHANCE;
  const hasFloat =
    typeof baseItem.minFloat === "number" && typeof baseItem.maxFloat === "number";

  const floatValue = hasFloat
    ? baseItem.minFloat + Math.random() * (baseItem.maxFloat - baseItem.minFloat)
    : null;
  const wear = floatValue !== null ? getWearFromFloat(floatValue) : null;

  return {
    ...baseItem,
    isStatTrak,
    floatValue,
    wear,
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

/**
 * Group container items by rarity key.
 */
function groupItemsByRarity(items, specialsList = []) {
  const groups = {};
  for (const item of items || []) {
    if (!groups[item.rarity]) groups[item.rarity] = [];
    groups[item.rarity].push(item);
  }
  if (specialsList && specialsList.length > 0) {
    groups["Rare Special"] = specialsList;
  }
  return groups;
}

/**
 * Play a short mechanical tick sound via WebAudio API.
 */
function playTickSound(audioCtx) {
  if (!audioCtx || audioCtx.state !== "running") return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.024);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + 0.028);
  } catch {
    // Ignore audio errors if browser blocks playback
  }
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================
export default function CaseOpening() {
  const [casesData, setCasesData] = useState(null);
  const [capsulesData, setCapsulesData] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const [activeTab, setActiveTab] = useState("cases"); // "cases" | "capsules" | "inventory"
  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [specialsOpen, setSpecialsOpen] = useState(true);
  const [includeAllSpecials, setIncludeAllSpecials] = useState(true);
  const [specialTypeFilter, setSpecialTypeFilter] = useState("ALL");
  const [specialsLimit, setSpecialsLimit] = useState(SPECIALS_PAGE_SIZE);

  const [stripItems, setStripItems] = useState([]);
  const [isSpinning, setIsSpinning] = useState(false);
  const [result, setResult] = useState(null);
  const [inventory, setInventory] = useState([]);
  const [inventoryHydrated, setInventoryHydrated] = useState(false);
  const [rarityFilter, setRarityFilter] = useState("ALL");
  const [craftSelectedUids, setCraftSelectedUids] = useState([]);
  const [craftResult, setCraftResult] = useState(null);
  const [craftMessage, setCraftMessage] = useState("");
  const [inspectItem, setInspectItem] = useState(null);
  const [muted, setMuted] = useState(false);

  const stripX = useMotionValue(INITIAL_STRIP_X);
  const animControlsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const lastTickIdxRef = useRef(null);
  const pickerRef = useRef(null);

  // Load persisted inventory after mount to avoid SSR hydration mismatch
  useEffect(() => {
    setInventory(loadInventoryFromStorage());
    setInventoryHydrated(true);
  }, []);

  // Persist inventory whenever items change
  useEffect(() => {
    if (!inventoryHydrated) return;
    saveInventoryToStorage(inventory);
  }, [inventory, inventoryHydrated]);

  // Load cases immediately, then prefetch the larger capsules dataset in the background
  useEffect(() => {
    let cancelled = false;

    async function loadCapsules() {
      try {
        const res = await fetch("/data/capsules.json");
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) {
          setCapsulesData(json);
        }
      } catch {
        // Keep cases usable even if background capsule prefetch fails
      }
    }

    async function load() {
      try {
        const casesRes = await fetch("/data/cases.json");
        if (!casesRes.ok) {
          throw new Error("Failed to fetch /data/cases.json");
        }
        const casesJson = await casesRes.json();
        if (cancelled) return;
        setCasesData(casesJson);
        if (casesJson?.cases?.length > 0) {
          setSelectedId(casesJson.cases[0].id);
        }
        loadCapsules();
      } catch (err) {
        if (!cancelled) {
          setLoadError(err.message || "Could not load dataset.");
        }
      }
    }
    load();
    return () => {
      cancelled = true;
      animControlsRef.current?.stop();
    };
  }, []);

  const isCaseTab = activeTab === "cases";
  const isCapsuleTab = activeTab === "capsules";
  const isInventoryTab = activeTab === "inventory";
  const imgPrefix = isCapsuleTab
    ? capsulesData?.imgPrefix || DEFAULT_IMG_PREFIX
    : casesData?.imgPrefix || DEFAULT_IMG_PREFIX;

  const activeList = useMemo(() => {
    if (isInventoryTab) return [];
    const raw = isCaseTab ? casesData?.cases || [] : capsulesData?.capsules || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((entry) => entry.name.toLowerCase().includes(q));
  }, [isCaseTab, isInventoryTab, casesData, capsulesData, searchQuery]);

  const selectedContainer = useMemo(() => {
    if (isInventoryTab) return null;
    const fullList = isCaseTab ? casesData?.cases || [] : capsulesData?.capsules || [];
    return fullList.find((c) => c.id === selectedId) || fullList[0] || null;
  }, [isCaseTab, isInventoryTab, casesData, capsulesData, selectedId]);

  const history = useMemo(() => inventory.slice(0, HISTORY_LIMIT), [inventory]);

  const inventoryStats = useMemo(() => {
    let statTrakCount = 0;
    let rareCount = 0;
    let covertCount = 0;
    const rarityCounts = {};
    for (const item of inventory) {
      if (item.isStatTrak) statTrakCount += 1;
      if (item.rarity === "Rare Special") rareCount += 1;
      if (item.rarity === "Covert" || item.rarity === "Extraordinary") covertCount += 1;
      rarityCounts[item.rarity] = (rarityCounts[item.rarity] || 0) + 1;
    }
    return { statTrakCount, rareCount, covertCount, rarityCounts };
  }, [inventory]);

  const filteredInventory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inventory.filter((item) => {
      if (rarityFilter !== "ALL" && item.rarity !== rarityFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.containerName || "").toLowerCase().includes(q)
      );
    });
  }, [inventory, rarityFilter, searchQuery]);

  const allSpecials = useMemo(() => {
    if (!casesData?.specials) return [];
    const byType = new Map();
    const seenIds = new Set();
    for (const pool of Object.values(casesData.specials)) {
      for (const item of pool || []) {
        if (!item?.id || seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        const typeLabel = getSpecialTypeLabel(item);
        if (!byType.has(typeLabel)) byType.set(typeLabel, []);
        byType.get(typeLabel).push(item);
      }
    }

    // Interleave Gloves, Butterfly Knife, Karambit, and all other knife types near the top
    const priority = ["Gloves", "Butterfly Knife", "Karambit", "M9 Bayonet"];
    const orderedTypes = Array.from(byType.keys()).sort((a, b) => {
      const ia = priority.indexOf(a);
      const ib = priority.indexOf(b);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }
      return a.localeCompare(b);
    });

    const interleaved = [];
    let index = 0;
    let added = true;
    while (added) {
      added = false;
      for (const t of orderedTypes) {
        const list = byType.get(t);
        if (index < list.length) {
          interleaved.push(list[index]);
          added = true;
        }
      }
      index += 1;
    }
    return interleaved;
  }, [casesData]);

  const officialSpecials = useMemo(() => {
    if (!isCaseTab || !selectedContainer?.specialKey || !casesData?.specials) {
      return [];
    }
    return casesData.specials[selectedContainer.specialKey] || [];
  }, [isCaseTab, selectedContainer, casesData]);

  const specialsList = useMemo(() => {
    if (!isCaseTab || !selectedContainer?.specialKey) return [];
    return includeAllSpecials && allSpecials.length > 0 ? allSpecials : officialSpecials;
  }, [isCaseTab, selectedContainer, includeAllSpecials, allSpecials, officialSpecials]);

  const specialCategories = useMemo(() => {
    const counts = new Map();
    for (const item of specialsList) {
      const label = getSpecialTypeLabel(item);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    const priority = ["Gloves", "Butterfly Knife", "Karambit", "M9 Bayonet"];
    return Array.from(counts.entries()).sort((a, b) => {
      const ia = priority.indexOf(a[0]);
      const ib = priority.indexOf(b[0]);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }
      return a[0].localeCompare(b[0]);
    });
  }, [specialsList]);

  const filteredSpecials = useMemo(() => {
    if (specialTypeFilter === "ALL") return specialsList;
    return specialsList.filter((item) => getSpecialTypeLabel(item) === specialTypeFilter);
  }, [specialsList, specialTypeFilter]);

  const visibleSpecials = useMemo(
    () => filteredSpecials.slice(0, specialsLimit),
    [filteredSpecials, specialsLimit]
  );

  const craftSelectedSet = useMemo(() => new Set(craftSelectedUids), [craftSelectedUids]);

  const craftSelectedItems = useMemo(() => {
    if (craftSelectedUids.length === 0) return [];
    const byUid = new Map(inventory.map((i) => [i.uid, i]));
    return craftSelectedUids.map((uid) => byUid.get(uid)).filter(Boolean);
  }, [craftSelectedUids, inventory]);

  const activeCraftRarity = craftSelectedItems[0]?.rarity || null;
  const activeCraftTier = activeCraftRarity ? CRAFT_TIERS[activeCraftRarity] : null;

  const poolByGrade = useMemo(() => {
    if (!selectedContainer) return {};
    return groupItemsByRarity(selectedContainer.items, specialsList);
  }, [selectedContainer, specialsList]);

  const gradesConfig = isCaseTab ? CASE_GRADES : CAPSULE_GRADES;

  // Populate an idle preview strip whenever the selected container changes
  useEffect(() => {
    if (isInventoryTab || !selectedContainer || isSpinning) return;
    const preview = Array.from({ length: STRIP_LENGTH }, () =>
      rollContainerItem(poolByGrade, gradesConfig)
    ).filter(Boolean);
    setStripItems(preview);
    stripX.set(INITIAL_STRIP_X);
  }, [isInventoryTab, selectedContainer, poolByGrade, gradesConfig, stripX, isSpinning]);

  async function handleTabSwitch(tab) {
    if (isSpinning || tab === activeTab) return;
    setActiveTab(tab);
    setSearchQuery("");
    setResult(null);
    if (tab === "inventory") {
      setRarityFilter("ALL");
      setCraftMessage("");
      return;
    }
    setSpecialsOpen(true);
    setSpecialsLimit(SPECIALS_PAGE_SIZE);
    let nextData = tab === "cases" ? casesData : capsulesData;
    if (tab === "capsules" && !capsulesData) {
      try {
        const res = await fetch("/data/capsules.json");
        if (res.ok) {
          nextData = await res.json();
          setCapsulesData(nextData);
        }
      } catch (err) {
        setLoadError(err.message || "Failed to fetch /data/capsules.json");
      }
    }
    const nextList = tab === "cases" ? nextData?.cases || [] : nextData?.capsules || [];
    if (nextList.length > 0 && !nextList.some((c) => c.id === selectedId)) {
      setSelectedId(nextList[0].id);
    }
  }

  function handleSelectContainer(id) {
    if (isSpinning) return;
    setSelectedId(id);
    setResult(null);
    setSpecialTypeFilter("ALL");
    setSpecialsLimit(SPECIALS_PAGE_SIZE);
  }

  function handleToggleCraftItem(item) {
    setCraftMessage("");
    if (!CRAFT_TIERS[item.rarity]) {
      setCraftMessage(`${item.rarity} cannot be upgraded further.`);
      return;
    }
    if (craftSelectedSet.has(item.uid)) {
      setCraftSelectedUids((prev) => prev.filter((id) => id !== item.uid));
      return;
    }
    if (activeCraftRarity && item.rarity !== activeCraftRarity) {
      setCraftMessage(
        `Craft requires 10 items of the same rarity (${activeCraftRarity}). Clear selection to switch.`
      );
      return;
    }
    if (craftSelectedUids.length >= CRAFT_REQUIRED_COUNT) {
      setCraftMessage("All 10 craft slots are full. Click Craft or remove an item.");
      return;
    }
    setCraftSelectedUids((prev) => [...prev, item.uid]);
  }

  function handleAutoSelectCraft(rarity) {
    setCraftMessage("");
    const matching = inventory
      .filter((item) => item.rarity === rarity)
      .slice(0, CRAFT_REQUIRED_COUNT);
    if (matching.length < CRAFT_REQUIRED_COUNT) {
      setCraftMessage(`Need ${CRAFT_REQUIRED_COUNT} ${rarity} items (you have ${matching.length}).`);
      return;
    }
    setCraftSelectedUids(matching.map((i) => i.uid));
    setRarityFilter(rarity);
  }

  function handleExecuteCraft() {
    if (craftSelectedItems.length !== CRAFT_REQUIRED_COUNT) return;
    const crafted = craftUpgradeDrop(
      craftSelectedItems,
      casesData,
      capsulesData,
      allSpecials
    );
    if (!crafted) {
      setCraftMessage("Could not find a higher-tier item for this craft.");
      return;
    }
    const consumedSet = new Set(craftSelectedItems.map((i) => i.uid));
    setInventory((prev) => [crafted, ...prev.filter((i) => !consumedSet.has(i.uid))]);
    setCraftSelectedUids([]);
    setCraftResult(crafted);
    setInspectItem(crafted);
    setCraftMessage("");
    setRarityFilter("ALL");
  }

  function scrollPicker(direction) {
    if (!pickerRef.current) return;
    pickerRef.current.scrollBy({ left: direction * 360, behavior: "smooth" });
  }

  function ensureAudioContext() {
    if (typeof window === "undefined") return null;
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtxRef.current = new Ctx();
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }

  function handleOpen() {
    if (isSpinning || !selectedContainer) return;

    const audioCtx = muted ? null : ensureAudioContext();

    // 1. Roll winner FIRST using real CS2 odds
    const winner = rollDrop(poolByGrade, gradesConfig, isCaseTab);
    if (!winner) return;

    // 2. Build 60-card strip with winner placed at index 48
    const nextStrip = Array.from({ length: STRIP_LENGTH }, (_, idx) => {
      if (idx === WINNER_INDEX) return winner;
      return rollContainerItem(poolByGrade, gradesConfig) || winner;
    });

    setStripItems(nextStrip);
    setResult(null);
    setIsSpinning(true);

    // 3. Reset strip to start position and compute random landing offset inside card 48
    stripX.set(INITIAL_STRIP_X);
    lastTickIdxRef.current = Math.floor(-INITIAL_STRIP_X / CARD_STEP);

    const randomOffsetInsideCard = (Math.random() - 0.5) * (CARD_WIDTH * 0.68);
    const targetX = -(WINNER_INDEX * CARD_STEP + CARD_WIDTH / 2 + randomOffsetInsideCard);

    animControlsRef.current?.stop();
    animControlsRef.current = animate(stripX, targetX, {
      duration: SPIN_DURATION_SEC,
      ease: SPIN_EASE,
      onUpdate: (latestX) => {
        const currentIdx = Math.floor(-latestX / CARD_STEP);
        if (currentIdx !== lastTickIdxRef.current) {
          lastTickIdxRef.current = currentIdx;
          if (!muted && audioCtx) {
            playTickSound(audioCtx);
          }
        }
      },
      onComplete: () => {
        const droppedItem = {
          ...winner,
          containerName: selectedContainer.name,
          containerType: isCaseTab ? "case" : "capsule",
          openedAt: new Date().toISOString(),
        };
        setIsSpinning(false);
        setResult(droppedItem);
        setInspectItem(droppedItem);
        setInventory((prev) => [droppedItem, ...prev]);
      },
    });
  }

  // ==========================================================================
  // RENDER STATES
  // ==========================================================================
  if (loadError) {
    return (
      <div style={styles.page}>
        <div style={styles.errorBox}>
          <h2 style={{ margin: "0 0 8px", color: "#eb4b4b" }}>Failed to load CS2 data</h2>
          <p style={{ margin: 0, color: "#a4b0c3" }}>{loadError}</p>
          <p style={{ margin: "12px 0 0", fontSize: 13, color: "#7f8ba3" }}>
            Run <code>node scripts/build-data.mjs</code> to generate{" "}
            <code>public/data/cases.json</code> and <code>public/data/capsules.json</code>.
          </p>
        </div>
      </div>
    );
  }

  if (!casesData) {
    return (
      <div style={styles.page}>
        <div style={styles.loadingBox}>Loading CS2 cases...</div>
      </div>
    );
  }

  const totalPoolWeight = gradesConfig
    .filter((g) => (poolByGrade[g.key] || []).length > 0)
    .reduce((sum, g) => sum + g.weight, 0);

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        {/* Header */}
        <header style={styles.header}>
          <div>
            <div style={styles.eyebrow}>CS2 CASE OPENING SIMULATOR</div>
            <h1 style={styles.title}>
              {isInventoryTab
                ? "My Inventory"
                : selectedContainer
                  ? selectedContainer.name
                  : "Select a Container"}
            </h1>
          </div>

          <div style={styles.headerActions}>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              style={styles.secondaryBtn}
              title={muted ? "Unmute tick sound" : "Mute tick sound"}
            >
              {muted ? "Sound: Off" : "Sound: On"}
            </button>
          </div>
        </header>

        {/* Tabs + Search */}
        <section style={styles.toolbar}>
          <div style={styles.tabs}>
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => handleTabSwitch("cases")}
              style={{
                ...styles.tabBtn,
                ...(isCaseTab ? styles.tabBtnActive : {}),
                opacity: isSpinning ? 0.6 : 1,
              }}
            >
              Cases ({casesData.cases.length})
            </button>
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => handleTabSwitch("capsules")}
              style={{
                ...styles.tabBtn,
                ...(isCapsuleTab ? styles.tabBtnActive : {}),
                opacity: isSpinning ? 0.6 : 1,
              }}
            >
              Sticker / Patch Capsules
              {capsulesData?.capsules ? ` (${capsulesData.capsules.length})` : ""}
            </button>
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => handleTabSwitch("inventory")}
              style={{
                ...styles.tabBtn,
                ...(isInventoryTab ? styles.tabBtnActive : {}),
                opacity: isSpinning ? 0.6 : 1,
              }}
            >
              Inventory ({inventory.length})
            </button>
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isInventoryTab
                ? "Search inventory items or cases..."
                : `Search ${isCaseTab ? "cases" : "capsules"}...`
            }
            style={styles.searchInput}
          />
        </section>

        {isInventoryTab ? (
          <section style={styles.panel}>
            <div style={styles.panelHeader}>
              <h2 style={styles.panelTitle}>Saved Inventory ({inventory.length})</h2>
              <span style={styles.panelSub}>
                Saved automatically in your browser · Never lost on refresh
              </span>
            </div>

            <div style={styles.oddsBar}>
              <div style={styles.oddsPill}>
                <span>Total Items:</span>
                <strong style={{ color: "#f1f5f9" }}>{inventory.length}</strong>
              </div>
              <div style={styles.oddsPill}>
                <span style={{ color: "#cf6a32", fontWeight: 700 }}>StatTrak™:</span>
                <strong style={{ color: "#f1f5f9" }}>{inventoryStats.statTrakCount}</strong>
              </div>
              <div style={styles.oddsPill}>
                <span style={{ color: "#ffd700", fontWeight: 700 }}>★ Rare Special:</span>
                <strong style={{ color: "#f1f5f9" }}>{inventoryStats.rareCount}</strong>
              </div>
              <div style={styles.oddsPill}>
                <span style={{ color: "#eb4b4b", fontWeight: 700 }}>
                  Covert / Extraordinary:
                </span>
                <strong style={{ color: "#f1f5f9" }}>{inventoryStats.covertCount}</strong>
              </div>
            </div>

            {/* Trade-Up Craft Panel (10 -> 1) */}
            <div style={styles.craftPanel}>
              <div style={styles.panelHeader}>
                <div>
                  <h3 style={styles.craftTitle}>Trade-Up Craft (10 → 1)</h3>
                  <div style={styles.panelSub}>
                    10 Ko&apos;k → Epik · 10 Epik → Legendarniy · 10 Legendarniy → Qizil · 10 Qizil →
                    Oltin (Knife / Gloves)
                  </div>
                </div>
                <span style={styles.panelSub}>
                  {craftSelectedItems.length} / {CRAFT_REQUIRED_COUNT} selected
                  {activeCraftTier ? ` · ${activeCraftTier.label}` : ""}
                </span>
              </div>

              {/* 10 Craft Slots */}
              <div style={styles.craftSlotsRow}>
                {Array.from({ length: CRAFT_REQUIRED_COUNT }, (_, idx) => {
                  const slotItem = craftSelectedItems[idx];
                  const slotColor = slotItem
                    ? RARITY_COLOR_MAP[slotItem.rarity] || "#4b69ff"
                    : "#242f44";
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={!slotItem}
                      onClick={() => slotItem && handleToggleCraftItem(slotItem)}
                      title={slotItem ? `Remove ${slotItem.name}` : `Slot ${idx + 1}`}
                      style={{
                        ...styles.craftSlot,
                        borderColor: slotColor,
                        cursor: slotItem ? "pointer" : "default",
                      }}
                    >
                      {slotItem ? (
                        <img
                          src={buildImageUrl(DEFAULT_IMG_PREFIX, slotItem.img, "256fx192f")}
                          alt={slotItem.name}
                          decoding="async"
                          onError={handleImgError}
                          style={styles.craftSlotImg}
                        />
                      ) : (
                        <span style={styles.craftSlotEmpty}>{idx + 1}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Auto-select & Craft Actions */}
              <div style={styles.craftActions}>
                {Object.entries(CRAFT_TIERS).map(([rarity, info]) => {
                  const available = inventoryStats.rarityCounts[rarity] || 0;
                  if (available === 0) return null;
                  const ready = available >= CRAFT_REQUIRED_COUNT;
                  const color = RARITY_COLOR_MAP[rarity] || "#4b69ff";
                  return (
                    <button
                      key={rarity}
                      type="button"
                      disabled={!ready}
                      onClick={() => handleAutoSelectCraft(rarity)}
                      style={{
                        ...styles.filterPill,
                        borderColor: ready ? color : "#242f44",
                        color: ready ? "#f1f5f9" : "#64748b",
                        opacity: ready ? 1 : 0.65,
                        cursor: ready ? "pointer" : "not-allowed",
                      }}
                    >
                      <span style={{ ...styles.oddsDot, backgroundColor: color }} />
                      <span>
                        Auto 10: {rarity} ({available}/10)
                      </span>
                    </button>
                  );
                })}

                <div style={styles.craftActionButtons}>
                  {craftSelectedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCraftSelectedUids([]);
                        setCraftMessage("");
                      }}
                      style={styles.secondaryBtn}
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={craftSelectedItems.length !== CRAFT_REQUIRED_COUNT}
                    onClick={handleExecuteCraft}
                    style={{
                      ...styles.craftBtn,
                      ...(craftSelectedItems.length !== CRAFT_REQUIRED_COUNT
                        ? styles.openBtnDisabled
                        : {}),
                    }}
                  >
                    Craft 10 → 1
                  </button>
                </div>
              </div>

              {craftMessage && <div style={styles.craftHint}>{craftMessage}</div>}

              {craftResult && (
                <div
                  style={{
                    ...styles.craftResultBanner,
                    borderColor: RARITY_COLOR_MAP[craftResult.rarity] || "#ffd700",
                    background: `radial-gradient(circle at 20% 50%, ${
                      (RARITY_COLOR_MAP[craftResult.rarity] || "#ffd700") + "24"
                    }, #111622 70%)`,
                  }}
                >
                  <img
                    src={buildImageUrl(DEFAULT_IMG_PREFIX, craftResult.img, "256fx192f")}
                    alt={craftResult.name}
                    decoding="async"
                    onError={handleImgError}
                    style={styles.historyImg}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#ffd977" }}>
                      CRAFTED NEW ITEM!
                    </div>
                    <div style={styles.historyName}>
                      {craftResult.isStatTrak && (
                        <span style={styles.statTrakPrefix}>StatTrak™ </span>
                      )}
                      {craftResult.name}
                    </div>
                    <div style={styles.historyMeta}>
                      <span
                        style={{
                          color: RARITY_COLOR_MAP[craftResult.rarity] || "#ffd700",
                          fontWeight: 700,
                        }}
                      >
                        {craftResult.rarity}
                      </span>
                      {craftResult.wear && (
                        <span>
                          {" "}
                          · {craftResult.wear.name} ({craftResult.floatValue.toFixed(4)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => setInspectItem(craftResult)}
                      style={styles.inspect3dBtn}
                    >
                      3D View
                    </button>
                    <button
                      type="button"
                      onClick={() => setCraftResult(null)}
                      style={styles.secondaryBtn}
                    >
                      OK
                    </button>
                  </div>
                </div>
              )}
            </div>

            {inventory.length > 0 && (
              <div style={styles.filterBar}>
                <button
                  type="button"
                  onClick={() => setRarityFilter("ALL")}
                  style={{
                    ...styles.filterPill,
                    ...(rarityFilter === "ALL" ? styles.filterPillActive : {}),
                  }}
                >
                  All ({inventory.length})
                </button>
                {[...CASE_GRADES, ...CAPSULE_GRADES].map((g) => {
                  const count = inventoryStats.rarityCounts[g.key] || 0;
                  if (count === 0) return null;
                  const isActive = rarityFilter === g.key;
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => setRarityFilter(g.key)}
                      style={{
                        ...styles.filterPill,
                        borderColor: isActive ? g.color : "#242f44",
                        color: isActive ? "#ffffff" : "#aab7cc",
                        background: isActive ? `${g.color}24` : "#151c2a",
                      }}
                    >
                      <span
                        style={{
                          ...styles.oddsDot,
                          backgroundColor: g.color,
                        }}
                      />
                      <span>
                        {g.key} ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {inventory.length === 0 ? (
              <p style={styles.mutedText}>
                Your inventory is empty. Open a case or capsule and every drop will stay saved
                here!
              </p>
            ) : filteredInventory.length === 0 ? (
              <p style={styles.mutedText}>No inventory items match your current filter.</p>
            ) : (
              <div style={styles.inventoryGrid}>
                {filteredInventory.map((item) => {
                  const color = RARITY_COLOR_MAP[item.rarity] || "#4b69ff";
                  const isCraftable = Boolean(CRAFT_TIERS[item.rarity]);
                  const isSelectedForCraft = craftSelectedSet.has(item.uid);
                  return (
                    <div
                      key={item.uid}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleToggleCraftItem(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleToggleCraftItem(item);
                        }
                      }}
                      style={{
                        ...styles.inventoryCard,
                        borderTop: `3px solid ${isSelectedForCraft ? "#ffd700" : color}`,
                        borderRight: isSelectedForCraft
                          ? "1px solid #ffd700"
                          : "1px solid #222c40",
                        borderBottom: isSelectedForCraft
                          ? "1px solid #ffd700"
                          : "1px solid #222c40",
                        borderLeft: isSelectedForCraft
                          ? "1px solid #ffd700"
                          : "1px solid #222c40",
                        boxShadow: isSelectedForCraft
                          ? "0 0 16px rgba(255,215,0,0.28)"
                          : "none",
                        cursor: isCraftable ? "pointer" : "default",
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectItem(item);
                        }}
                        style={styles.card3dBadgeBtn}
                        title="Inspect in 3D"
                      >
                        3D
                      </button>
                      {isSelectedForCraft && (
                        <span style={styles.craftSelectedBadge}>Selected</span>
                      )}
                      <img
                        src={buildImageUrl(DEFAULT_IMG_PREFIX, item.img, "256fx192f")}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        onError={handleImgError}
                        style={styles.insideImg}
                      />
                      <div style={styles.insideName}>
                        {item.isStatTrak && (
                          <span style={styles.statTrakPrefix}>StatTrak™ </span>
                        )}
                        {item.name}
                      </div>
                      <div style={styles.inventoryMeta}>
                        <span style={{ color, fontWeight: 700 }}>{item.rarity}</span>
                        {item.wear ? (
                          <span>
                            {" "}
                            · {item.wear.short} ({item.floatValue.toFixed(4)})
                          </span>
                        ) : item.containerType === "case" ? (
                          <span> · Vanilla</span>
                        ) : null}
                      </div>
                      {item.containerName && (
                        <div style={styles.inventorySource}>{item.containerName}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>

        {/* Horizontally Scrollable Container Picker */}
        <section style={styles.pickerWrapper}>
          <button
            type="button"
            onClick={() => scrollPicker(-1)}
            style={styles.scrollArrow}
            aria-label="Scroll left"
          >
            ‹
          </button>

          <div ref={pickerRef} style={styles.pickerTrack}>
            {activeList.map((entry) => {
              const isSelected = selectedContainer?.id === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  disabled={isSpinning}
                  onClick={() => handleSelectContainer(entry.id)}
                  style={{
                    ...styles.pickerCard,
                    ...(isSelected ? styles.pickerCardActive : {}),
                    opacity: isSpinning && !isSelected ? 0.55 : 1,
                  }}
                >
                  <img
                    src={buildImageUrl(imgPrefix, entry.img, "256fx192f")}
                    alt={entry.name}
                    loading="lazy"
                    decoding="async"
                    onError={handleImgError}
                    style={styles.pickerImg}
                  />
                  <span style={styles.pickerLabel}>{entry.name}</span>
                </button>
              );
            })}
            {!isCaseTab && !capsulesData && (
              <div style={styles.emptySearch}>Loading capsules...</div>
            )}
            {activeList.length === 0 && (isCaseTab || capsulesData) && (
              <div style={styles.emptySearch}>No matching containers found.</div>
            )}
          </div>

          <button
            type="button"
            onClick={() => scrollPicker(1)}
            style={styles.scrollArrow}
            aria-label="Scroll right"
          >
            ›
          </button>
        </section>

        {/* Roulette Stage */}
        <section style={styles.rouletteSection}>
          <div style={styles.rouletteViewport}>
            {/* Gold Center Marker */}
            <div style={styles.centerMarker} aria-hidden="true">
              <div style={styles.markerCapTop} />
              <div style={styles.markerLine} />
              <div style={styles.markerCapBottom} />
            </div>

            {/* Animated 60-card Strip */}
            <motion.div
              style={{
                ...styles.rouletteStrip,
                x: stripX,
              }}
            >
              {stripItems.map((item, idx) => {
                const color = RARITY_COLOR_MAP[item.rarity] || "#4b69ff";
                const isGoldTile = item.rarity === "Rare Special";
                return (
                  <div
                    key={`${idx}-${item.id}`}
                    style={{
                      ...styles.rouletteCard,
                      borderBottom: `4px solid ${color}`,
                      background: isGoldTile
                        ? "linear-gradient(180deg, rgba(255,215,0,0.22) 0%, rgba(30,24,10,0.95) 100%)"
                        : `linear-gradient(180deg, ${color}1e 0%, #141a26 100%)`,
                    }}
                  >
                    {isGoldTile ? (
                      <div style={styles.goldMystery}>
                        <div style={styles.goldStar}>★</div>
                        <div style={styles.goldText}>RARE SPECIAL</div>
                      </div>
                    ) : (
                      <>
                        <img
                          src={buildImageUrl(imgPrefix, item.img, "256fx192f")}
                          alt={item.name}
                          decoding="async"
                          onError={handleImgError}
                          style={styles.rouletteImg}
                        />
                        <div style={styles.rouletteName}>{item.name}</div>
                      </>
                    )}
                  </div>
                );
              })}
            </motion.div>
          </div>

          <div style={styles.openActionRow}>
            <button
              type="button"
              disabled={isSpinning || !selectedContainer}
              onClick={handleOpen}
              style={{
                ...styles.openBtn,
                ...(isSpinning ? styles.openBtnDisabled : {}),
              }}
            >
              {isSpinning
                ? "Unlocking..."
                : `Open ${isCaseTab ? "Case" : "Capsule"}`}
            </button>
          </div>
        </section>

        {/* Result Reveal Card */}
        <AnimatePresence mode="wait">
          {result && (
            <motion.section
              key={result.uid}
              initial={{ opacity: 0, scale: 0.86, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ type: "spring", stiffness: 270, damping: 20 }}
              style={{
                ...styles.resultCard,
                borderColor: RARITY_COLOR_MAP[result.rarity] || "#ffd700",
                boxShadow: `0 0 42px ${
                  (RARITY_COLOR_MAP[result.rarity] || "#ffd700") + "45"
                }, 0 18px 40px rgba(0,0,0,0.55)`,
                background: `radial-gradient(circle at 50% 25%, ${
                  (RARITY_COLOR_MAP[result.rarity] || "#ffd700") + "26"
                }, #111622 70%)`,
              }}
            >
              <div
                style={{
                  ...styles.resultBadge,
                  backgroundColor: `${RARITY_COLOR_MAP[result.rarity] || "#ffd700"}24`,
                  color: RARITY_COLOR_MAP[result.rarity] || "#ffd700",
                  borderColor: `${RARITY_COLOR_MAP[result.rarity] || "#ffd700"}66`,
                }}
              >
                {result.rarity}
              </div>

              <img
                src={buildImageUrl(imgPrefix, result.img, "360fx270f")}
                alt={result.name}
                decoding="async"
                onError={handleImgError}
                style={styles.resultImg}
              />

              <h2 style={styles.resultName}>
                {result.isStatTrak && (
                  <span style={styles.statTrakPrefix}>StatTrak™ </span>
                )}
                {result.name}
              </h2>

              <div style={styles.resultMetaRow}>
                {result.wear ? (
                  <>
                    <span style={styles.metaPill}>{result.wear.name}</span>
                    <span style={styles.metaPill}>
                      Float: {result.floatValue.toFixed(8)}
                    </span>
                  </>
                ) : isCaseTab ? (
                  <span style={styles.metaPill}>Vanilla (No Float)</span>
                ) : (
                  <span style={styles.metaPill}>{selectedContainer?.type || "Capsule"}</span>
                )}

                {result.collection && (
                  <span style={styles.metaPill}>{result.collection}</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setInspectItem(result)}
                style={styles.inspect3dBtn}
              >
                Inspect 3D Model
              </button>
            </motion.section>
          )}
        </AnimatePresence>

        {/* History of Last 10 Drops */}
        <section style={styles.panel}>
          <div style={styles.panelHeader}>
            <h2 style={styles.panelTitle}>Recent Drops (Last {HISTORY_LIMIT})</h2>
            <div style={styles.recentActions}>
              <span style={styles.panelSub}>{inventory.length} saved in inventory</span>
              <button
                type="button"
                disabled={isSpinning}
                onClick={() => handleTabSwitch("inventory")}
                style={styles.inlineLinkBtn}
              >
                Open Inventory ({inventory.length}) →
              </button>
            </div>
          </div>

          {history.length === 0 ? (
            <p style={styles.mutedText}>
              No drops yet. Click &ldquo;Open {isCaseTab ? "Case" : "Capsule"}&rdquo; above to
              start!
            </p>
          ) : (
            <div style={styles.historyGrid}>
              {history.map((drop) => {
                const color = RARITY_COLOR_MAP[drop.rarity] || "#4b69ff";
                return (
                  <button
                    key={drop.uid}
                    type="button"
                    onClick={() => setInspectItem(drop)}
                    title="Click to inspect in 3D"
                    style={{
                      ...styles.historyCard,
                      borderLeft: `4px solid ${color}`,
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <img
                      src={buildImageUrl(imgPrefix, drop.img, "256fx192f")}
                      alt={drop.name}
                      loading="lazy"
                      decoding="async"
                      onError={handleImgError}
                      style={styles.historyImg}
                    />
                    <div style={styles.historyInfo}>
                      <div style={styles.historyName}>
                        {drop.isStatTrak && (
                          <span style={styles.statTrakPrefix}>StatTrak™ </span>
                        )}
                        {drop.name}
                      </div>
                      <div style={styles.historyMeta}>
                        <span style={{ color }}>{drop.rarity}</span>
                        {drop.wear && (
                          <span>
                            {" "}
                            · {drop.wear.short} ({drop.floatValue.toFixed(4)})
                          </span>
                        )}
                      </div>
                    </div>
                    <span style={styles.history3dTag}>3D</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Inside This Case / Capsule */}
        {selectedContainer && (
          <section style={styles.panel}>
            <div style={styles.panelHeader}>
              <h2 style={styles.panelTitle}>
                Inside this {isCaseTab ? "case" : "capsule"}
              </h2>
              <span style={styles.panelSub}>Official CS2 Drop Rates</span>
            </div>

            <div style={styles.oddsBar}>
              {gradesConfig.map((g) => {
                const count = (poolByGrade[g.key] || []).length;
                if (count === 0) return null;
                const pct = totalPoolWeight > 0 ? (g.weight / totalPoolWeight) * 100 : g.weight;
                return (
                  <div key={g.key} style={styles.oddsPill}>
                    <span
                      style={{
                        ...styles.oddsDot,
                        backgroundColor: g.color,
                      }}
                    />
                    <span>{g.label}:</span>
                    <strong style={{ color: "#f1f5f9" }}>{pct.toFixed(2)}%</strong>
                  </div>
                );
              })}
            </div>

            {/* Standard Rarity Groups */}
            {gradesConfig
              .filter((g) => g.key !== "Rare Special")
              .slice()
              .reverse()
              .map((g) => {
                const items = poolByGrade[g.key] || [];
                if (items.length === 0) return null;
                const pct = totalPoolWeight > 0 ? (g.weight / totalPoolWeight) * 100 : g.weight;

                return (
                  <div key={g.key} style={styles.gradeGroup}>
                    <div style={styles.gradeHeading}>
                      <span style={{ color: g.color, fontWeight: 700 }}>{g.key}</span>
                      <span style={styles.gradePct}>
                        {pct.toFixed(2)}% ({items.length} items)
                      </span>
                    </div>

                    <div style={styles.insideGrid}>
                      {items.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            ...styles.insideCard,
                            borderTop: `3px solid ${g.color}`,
                          }}
                        >
                          <img
                            src={buildImageUrl(imgPrefix, item.img, "256fx192f")}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            onError={handleImgError}
                            style={styles.insideImg}
                          />
                          <div style={styles.insideName}>{item.name}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

            {/* Collapsible Gold Knives / Gloves Section */}
            {specialsList.length > 0 && (
              <details
                style={styles.specialDetails}
                open={specialsOpen}
                onToggle={(e) => setSpecialsOpen(e.currentTarget.open)}
              >
                <summary style={styles.specialSummary}>
                  <span>
                    ★ Rare Special Items (Knives / Gloves) — 0.26% ({specialsList.length}{" "}
                    items)
                  </span>
                </summary>
                {specialsOpen && (
                  <div style={{ marginTop: 14 }}>
                    <div style={styles.filterBar}>
                      <button
                        type="button"
                        disabled={isSpinning}
                        onClick={() => {
                          setIncludeAllSpecials(true);
                          setSpecialTypeFilter("ALL");
                        }}
                        style={{
                          ...styles.filterPill,
                          ...(includeAllSpecials ? styles.filterPillActive : {}),
                          opacity: isSpinning ? 0.6 : 1,
                        }}
                      >
                        All Knives &amp; Gloves ({allSpecials.length})
                      </button>
                      <button
                        type="button"
                        disabled={isSpinning}
                        onClick={() => {
                          setIncludeAllSpecials(false);
                          setSpecialTypeFilter("ALL");
                        }}
                        style={{
                          ...styles.filterPill,
                          ...(!includeAllSpecials ? styles.filterPillActive : {}),
                          opacity: isSpinning ? 0.6 : 1,
                        }}
                      >
                        Case Official Pool ({officialSpecials.length})
                      </button>
                    </div>

                    <div style={styles.filterBar}>
                      <button
                        type="button"
                        onClick={() => {
                          setSpecialTypeFilter("ALL");
                          setSpecialsLimit(SPECIALS_PAGE_SIZE);
                        }}
                        style={{
                          ...styles.filterPill,
                          ...(specialTypeFilter === "ALL" ? styles.filterPillActive : {}),
                        }}
                      >
                        All Types ({specialsList.length})
                      </button>
                      {specialCategories.map(([label, count]) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => {
                            setSpecialTypeFilter(label);
                            setSpecialsLimit(SPECIALS_PAGE_SIZE);
                          }}
                          style={{
                            ...styles.filterPill,
                            ...(specialTypeFilter === label ? styles.filterPillActive : {}),
                          }}
                        >
                          {label} ({count})
                        </button>
                      ))}
                    </div>

                    <div style={styles.insideGrid}>
                      {visibleSpecials.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            ...styles.insideCard,
                            borderTop: "3px solid #ffd700",
                            background:
                              "linear-gradient(180deg, rgba(255,215,0,0.09) 0%, #141a26 100%)",
                          }}
                        >
                          <img
                            src={buildImageUrl(imgPrefix, item.img, "256fx192f")}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            onError={handleImgError}
                            style={styles.insideImg}
                          />
                          <div style={styles.insideName}>{item.name}</div>
                        </div>
                      ))}
                    </div>

                    {visibleSpecials.length < filteredSpecials.length && (
                      <div style={styles.loadMoreRow}>
                        <button
                          type="button"
                          onClick={() => setSpecialsLimit((n) => n + SPECIALS_PAGE_SIZE)}
                          style={styles.secondaryBtn}
                        >
                          Show more ({visibleSpecials.length} / {filteredSpecials.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpecialsLimit(filteredSpecials.length)}
                          style={styles.inlineLinkBtn}
                        >
                          Show all {filteredSpecials.length}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </details>
            )}
          </section>
        )}
          </>
        )}
      </div>

      <Skin3DModal
        item={inspectItem}
        imgPrefix={
          inspectItem?.containerType === "capsule"
            ? capsulesData?.imgPrefix || DEFAULT_IMG_PREFIX
            : casesData?.imgPrefix || DEFAULT_IMG_PREFIX
        }
        rarityColor={RARITY_COLOR_MAP[inspectItem?.rarity] || "#ffd700"}
        onClose={() => setInspectItem(null)}
      />
    </div>
  );
}

// ============================================================================
// INLINE STYLES (Dark Theme + Gold Accent, Responsive)
// ============================================================================
const styles = {
  page: {
    minHeight: "100vh",
    background:
      "radial-gradient(circle at top center, #1b2234 0%, #0b0e14 55%, #07090d 100%)",
    color: "#e6edf7",
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    padding: "24px 16px 64px",
  },
  container: {
    maxWidth: 1120,
    margin: "0 auto",
    display: "flex",
    flexDirection: "column",
    gap: 20,
  },
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.14em",
    color: "#e6b84c",
    marginBottom: 4,
  },
  title: {
    margin: 0,
    fontSize: "clamp(1.4rem, 3vw, 2rem)",
    fontWeight: 800,
    color: "#f8fafc",
  },
  headerActions: {
    display: "flex",
    gap: 10,
  },
  secondaryBtn: {
    background: "#161d2b",
    color: "#d4dce8",
    border: "1px solid #2b354b",
    borderRadius: 8,
    padding: "8px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  toolbar: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  tabs: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  tabBtn: {
    background: "#131926",
    color: "#9aa8bf",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#252f44",
    borderRadius: 10,
    padding: "10px 16px",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.15s ease",
  },
  tabBtnActive: {
    background: "linear-gradient(135deg, rgba(230,184,76,0.2), rgba(230,184,76,0.06))",
    color: "#ffd977",
    borderColor: "#e6b84c",
  },
  searchInput: {
    background: "#121722",
    color: "#eef2f8",
    border: "1px solid #263046",
    borderRadius: 10,
    padding: "10px 14px",
    fontSize: 14,
    minWidth: 220,
    flex: "0 1 260px",
    outline: "none",
  },
  pickerWrapper: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "#101520",
    border: "1px solid #1f283b",
    borderRadius: 14,
    padding: "10px 8px",
  },
  scrollArrow: {
    flexShrink: 0,
    width: 32,
    height: 72,
    borderRadius: 8,
    border: "1px solid #263147",
    background: "#161d2c",
    color: "#e6b84c",
    fontSize: 22,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  pickerTrack: {
    display: "flex",
    gap: 10,
    overflowX: "auto",
    padding: "4px 2px",
    flex: 1,
    scrollbarWidth: "thin",
  },
  pickerCard: {
    flex: "0 0 132px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    padding: "10px 8px",
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#222c40",
    background: "#151c2a",
    color: "#cdd6e5",
    cursor: "pointer",
    textAlign: "center",
  },
  pickerCardActive: {
    borderColor: "#e6b84c",
    background: "linear-gradient(180deg, rgba(230,184,76,0.16), #161d2b)",
    boxShadow: "0 0 18px rgba(230,184,76,0.22)",
    color: "#fff",
  },
  pickerImg: {
    width: 86,
    height: 64,
    objectFit: "contain",
  },
  pickerLabel: {
    fontSize: 11,
    fontWeight: 600,
    lineHeight: 1.25,
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
  emptySearch: {
    padding: "24px 16px",
    color: "#8a98b0",
    fontSize: 14,
  },
  rouletteSection: {
    background: "#0f141e",
    border: "1px solid #242e42",
    borderRadius: 16,
    padding: "20px 14px",
    boxShadow: "0 20px 44px rgba(0,0,0,0.45)",
  },
  rouletteViewport: {
    position: "relative",
    width: "100%",
    height: CARD_HEIGHT + 24,
    overflow: "hidden",
    borderRadius: 12,
    background: "#090c12",
    border: "1px solid #1e273a",
    maskImage:
      "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
    WebkitMaskImage:
      "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
  },
  centerMarker: {
    position: "absolute",
    left: "50%",
    top: 0,
    bottom: 0,
    transform: "translateX(-50%)",
    zIndex: 10,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    pointerEvents: "none",
  },
  markerCapTop: {
    width: 0,
    height: 0,
    borderLeft: "7px solid transparent",
    borderRight: "7px solid transparent",
    borderTop: "9px solid #ffd700",
  },
  markerLine: {
    flex: 1,
    width: 2,
    background: "linear-gradient(180deg, #ffd700, rgba(255,215,0,0.85))",
    boxShadow: "0 0 12px #ffd700",
  },
  markerCapBottom: {
    width: 0,
    height: 0,
    borderLeft: "7px solid transparent",
    borderRight: "7px solid transparent",
    borderBottom: "9px solid #ffd700",
  },
  rouletteStrip: {
    position: "absolute",
    top: 12,
    left: "50%",
    display: "flex",
    gap: CARD_GAP,
    willChange: "transform",
  },
  rouletteCard: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    flexShrink: 0,
    borderRadius: 8,
    padding: "8px 8px 6px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "space-between",
    borderTop: "1px solid #242f44",
    borderRight: "1px solid #242f44",
    borderLeft: "1px solid #242f44",
    borderBottom: "4px solid #242f44",
    boxSizing: "border-box",
  },
  rouletteImg: {
    width: 106,
    height: 78,
    objectFit: "contain",
    pointerEvents: "none",
  },
  rouletteName: {
    width: "100%",
    fontSize: 11,
    fontWeight: 600,
    color: "#dbe4f2",
    textAlign: "center",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  goldMystery: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  goldStar: {
    fontSize: 34,
    color: "#ffd700",
    textShadow: "0 0 16px rgba(255,215,0,0.7)",
    lineHeight: 1,
  },
  goldText: {
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: "0.08em",
    color: "#ffd977",
  },
  openActionRow: {
    marginTop: 18,
    display: "flex",
    justifyContent: "center",
  },
  openBtn: {
    background: "linear-gradient(135deg, #f0c453 0%, #c89122 100%)",
    color: "#111318",
    border: "none",
    borderRadius: 10,
    padding: "13px 34px",
    fontSize: 16,
    fontWeight: 800,
    letterSpacing: "0.03em",
    cursor: "pointer",
    boxShadow: "0 8px 24px rgba(230,184,76,0.35)",
  },
  openBtnDisabled: {
    opacity: 0.55,
    cursor: "not-allowed",
    boxShadow: "none",
  },
  resultCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#ffd700",
    padding: "24px 20px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: 10,
  },
  resultBadge: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    padding: "4px 12px",
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "transparent",
  },
  resultImg: {
    width: "min(280px, 75vw)",
    height: 190,
    objectFit: "contain",
  },
  resultName: {
    margin: 0,
    fontSize: "clamp(1.2rem, 2.6vw, 1.65rem)",
    fontWeight: 800,
    color: "#ffffff",
  },
  statTrakPrefix: {
    color: "#cf6a32",
    fontWeight: 800,
  },
  resultMetaRow: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  metaPill: {
    background: "rgba(15, 21, 33, 0.85)",
    border: "1px solid #2b364d",
    borderRadius: 8,
    padding: "5px 11px",
    fontSize: 13,
    color: "#cbd5e1",
  },
  panel: {
    background: "#101520",
    border: "1px solid #1f283b",
    borderRadius: 14,
    padding: "18px 18px",
  },
  panelHeader: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 8,
    marginBottom: 14,
  },
  panelTitle: {
    margin: 0,
    fontSize: 17,
    fontWeight: 700,
    color: "#f1f5f9",
  },
  panelSub: {
    fontSize: 12,
    color: "#8b9ab2",
  },
  mutedText: {
    margin: 0,
    fontSize: 14,
    color: "#8b9ab2",
  },
  historyGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
    gap: 10,
  },
  historyCard: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    background: "#151c2a",
    borderRadius: 10,
    padding: "8px 10px",
    borderTop: "1px solid #222c40",
    borderRight: "1px solid #222c40",
    borderBottom: "1px solid #222c40",
    borderLeft: "4px solid #222c40",
  },
  historyImg: {
    width: 60,
    height: 45,
    objectFit: "contain",
    flexShrink: 0,
  },
  historyInfo: {
    minWidth: 0,
    flex: 1,
  },
  historyName: {
    fontSize: 13,
    fontWeight: 600,
    color: "#f1f5f9",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  historyMeta: {
    fontSize: 11,
    color: "#9aa8bf",
    marginTop: 2,
  },
  oddsBar: {
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 18,
  },
  oddsPill: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#151c2a",
    border: "1px solid #242f44",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 12,
    color: "#aab7cc",
  },
  oddsDot: {
    width: 9,
    height: 9,
    borderRadius: "50%",
    display: "inline-block",
  },
  gradeGroup: {
    marginBottom: 18,
  },
  gradeHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    fontSize: 13,
  },
  gradePct: {
    color: "#8b9ab2",
    fontSize: 12,
  },
  insideGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: 10,
  },
  recentActions: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  inlineLinkBtn: {
    background: "transparent",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#2d3a54",
    borderRadius: 8,
    padding: "4px 10px",
    fontSize: 12,
    fontWeight: 600,
    color: "#ffd977",
    cursor: "pointer",
  },
  filterBar: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  filterPill: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#151c2a",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#242f44",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 12,
    fontWeight: 600,
    color: "#aab7cc",
    cursor: "pointer",
  },
  filterPillActive: {
    borderColor: "#e6b84c",
    color: "#ffd977",
    background: "rgba(230,184,76,0.14)",
  },
  inventoryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))",
    gap: 12,
  },
  inventoryCard: {
    position: "relative",
    background: "#141a26",
    borderTop: "3px solid #222c40",
    borderRight: "1px solid #222c40",
    borderBottom: "1px solid #222c40",
    borderLeft: "1px solid #222c40",
    borderRadius: 10,
    padding: "12px 10px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    textAlign: "center",
    color: "#e6edf7",
  },
  craftPanel: {
    background: "#141a26",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#263248",
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  craftTitle: {
    margin: 0,
    fontSize: 15,
    fontWeight: 700,
    color: "#ffd977",
  },
  craftSlotsRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(56px, 1fr))",
    gap: 8,
  },
  craftSlot: {
    height: 58,
    background: "#0f141e",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#242f44",
    borderRadius: 8,
    padding: 4,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  craftSlotImg: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
  },
  craftSlotEmpty: {
    fontSize: 12,
    fontWeight: 700,
    color: "#4a5872",
  },
  craftActions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  craftActionButtons: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginLeft: "auto",
  },
  craftBtn: {
    background: "linear-gradient(135deg, #f0c453 0%, #c89122 100%)",
    color: "#111318",
    border: "none",
    borderRadius: 8,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 800,
    cursor: "pointer",
  },
  craftHint: {
    fontSize: 12,
    color: "#f59e0b",
  },
  craftResultBanner: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 12px",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "#ffd700",
    borderRadius: 10,
  },
  craftSelectedBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    fontSize: 10,
    fontWeight: 700,
    padding: "2px 6px",
    borderRadius: 999,
    background: "#ffd700",
    color: "#111318",
  },
  card3dBadgeBtn: {
    position: "absolute",
    top: 6,
    left: 6,
    fontSize: 10,
    fontWeight: 800,
    padding: "3px 7px",
    borderRadius: 6,
    background: "rgba(230, 184, 76, 0.16)",
    border: "1px solid rgba(230, 184, 76, 0.45)",
    color: "#ffd977",
    cursor: "pointer",
  },
  inspect3dBtn: {
    marginTop: 4,
    background: "linear-gradient(135deg, rgba(230,184,76,0.22), rgba(230,184,76,0.08))",
    color: "#ffd977",
    border: "1px solid rgba(230,184,76,0.55)",
    borderRadius: 9,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },
  history3dTag: {
    fontSize: 10,
    fontWeight: 800,
    color: "#ffd977",
    background: "rgba(230, 184, 76, 0.14)",
    border: "1px solid rgba(230, 184, 76, 0.4)",
    borderRadius: 6,
    padding: "2px 6px",
    flexShrink: 0,
  },
  loadMoreRow: {
    marginTop: 14,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  inventoryMeta: {
    fontSize: 11,
    color: "#9aa8bf",
    lineHeight: 1.3,
  },
  inventorySource: {
    fontSize: 11,
    color: "#73829c",
    lineHeight: 1.25,
  },
  insideCard: {
    background: "#141a26",
    borderTop: "3px solid #222c40",
    borderRight: "1px solid #222c40",
    borderBottom: "1px solid #222c40",
    borderLeft: "1px solid #222c40",
    borderRadius: 10,
    padding: "10px 8px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    textAlign: "center",
  },
  insideImg: {
    width: 112,
    height: 84,
    objectFit: "contain",
  },
  insideName: {
    fontSize: 12,
    fontWeight: 600,
    color: "#dbe4f2",
    lineHeight: 1.3,
  },
  specialDetails: {
    marginTop: 8,
    background: "#141a26",
    border: "1px solid rgba(255,215,0,0.3)",
    borderRadius: 12,
    padding: "12px 14px",
  },
  specialSummary: {
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 14,
    color: "#ffd700",
    userSelect: "none",
  },
  loadingBox: {
    maxWidth: 460,
    margin: "80px auto",
    textAlign: "center",
    padding: 24,
    background: "#101520",
    borderRadius: 12,
    border: "1px solid #242e42",
    color: "#e6b84c",
    fontWeight: 600,
  },
  errorBox: {
    maxWidth: 560,
    margin: "80px auto",
    padding: 24,
    background: "#161219",
    borderRadius: 12,
    border: "1px solid #59262e",
  },
};
