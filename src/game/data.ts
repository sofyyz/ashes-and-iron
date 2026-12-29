export type Material = "none" | "cloth" | "leather" | "mail" | "plate";
export type Zone = "head" | "torso" | "arms" | "hands" | "legs";
export type DamageType = "cut" | "pierce" | "blunt";

export interface WeaponDef {
  id: string;
  name: string;
  mass: number; // kg
  length: number; // blade/shaft length beyond the grip, metres
  com: number; // centre of mass as a fraction of length
  edge: number; // cutting ability
  point: number; // thrust ability
  blunt: number; // impact ability
  head: number; // where the striking part begins (fraction of length)
  twoHanded: boolean;
  shield?: boolean;
  bite: number; // tendency to get stuck (chop / thrust)
  shieldDamage: number;
  sturdiness: number; // resistance to breaking
  halfGrip: boolean;
  desc: string;
  cost?: [number, number]; // ash, iron
}

export const WEAPONS: Record<string, WeaponDef> = {
  longsword: { id: "longsword", name: "Полуторный меч", mass: 1.6, length: 1.05, com: 0.3, edge: 1, point: 0.9, blunt: 0.45, head: 0.15, twoHanded: true, bite: 0.25, shieldDamage: 0.6, sturdiness: 1, halfGrip: true, desc: "Универсал: режет, колет, допускает полухват против лат.", cost: [60, 1] },
  arming: { id: "arming", name: "Меч и щит", mass: 1.1, length: 0.82, com: 0.25, edge: 0.95, point: 0.85, blunt: 0.4, head: 0.15, twoHanded: false, shield: true, bite: 0.2, shieldDamage: 0.5, sturdiness: 0.9, halfGrip: false, desc: "Быстрый клинок и деревянный щит.", cost: [50, 1] },
  axe: { id: "axe", name: "Бородовидный топор", mass: 2.2, length: 0.9, com: 0.78, edge: 1.15, point: 0.1, blunt: 0.75, head: 0.72, twoHanded: true, bite: 0.9, shieldDamage: 2.4, sturdiness: 1.1, halfGrip: true, desc: "Крушит щиты. Часто застревает — вытягивайте, пятясь.", cost: [70, 2] },
  mace: { id: "mace", name: "Шестопёр", mass: 2.0, length: 0.72, com: 0.75, edge: 0, point: 0, blunt: 1.35, head: 0.68, twoHanded: false, shield: true, bite: 0, shieldDamage: 1.4, sturdiness: 2, halfGrip: false, desc: "Латы не спасают от импульса.", cost: [65, 2] },
  spear: { id: "spear", name: "Копьё", mass: 1.8, length: 1.75, com: 0.4, edge: 0.3, point: 1.45, blunt: 0.35, head: 0.82, twoHanded: true, bite: 0.55, shieldDamage: 0.7, sturdiness: 0.6, halfGrip: true, desc: "Дистанция. Уязвимо вблизи, древко ломается.", cost: [55, 1] },
  halberd: { id: "halberd", name: "Алебарда", mass: 3.0, length: 1.6, com: 0.7, edge: 1.1, point: 1.0, blunt: 0.9, head: 0.76, twoHanded: true, bite: 0.7, shieldDamage: 2.0, sturdiness: 0.9, halfGrip: true, desc: "Огромный рычаг. Медленно, страшно.", cost: [110, 3] },
  dagger: { id: "dagger", name: "Рондель", mass: 0.45, length: 0.36, com: 0.2, edge: 0.55, point: 1.3, blunt: 0.1, head: 0.1, twoHanded: false, bite: 0.35, shieldDamage: 0.2, sturdiness: 1.2, halfGrip: false, desc: "Для щелей в доспехах на короткой дистанции.", cost: [25, 0] },
  rusty: { id: "rusty", name: "Ржавый меч", mass: 1.2, length: 0.8, com: 0.3, edge: 0.6, point: 0.5, blunt: 0.4, head: 0.15, twoHanded: false, shield: true, bite: 0.3, shieldDamage: 0.4, sturdiness: 0.45, halfGrip: false, desc: "Оружие полых." },
  bell: { id: "bell", name: "Колокол на цепи", mass: 9, length: 1.35, com: 0.85, edge: 0, point: 0, blunt: 0.95, head: 0.7, twoHanded: true, bite: 0, shieldDamage: 2.2, sturdiness: 9, halfGrip: false, desc: "Резонанс." },
  fangs: { id: "fangs", name: "Клыки", mass: 1, length: 0.1, com: 0.5, edge: 0.8, point: 0.8, blunt: 0.2, head: 0, twoHanded: false, bite: 0, shieldDamage: 0.1, sturdiness: 9, halfGrip: false, desc: "" },
};

export interface ArmorDef {
  id: string;
  name: string;
  zone: Zone;
  material: Material;
  mass: number;
  cost?: [number, number];
}

export const ARMOR: Record<string, ArmorDef> = {
  hood: { id: "hood", name: "Стёганый капюшон", zone: "head", material: "cloth", mass: 0.5, cost: [15, 0] },
  kettle: { id: "kettle", name: "Шапель", zone: "head", material: "plate", mass: 2, cost: [45, 1] },
  greathelm: { id: "greathelm", name: "Топфхельм", zone: "head", material: "plate", mass: 3.5, cost: [80, 2] },
  gambeson: { id: "gambeson", name: "Гамбезон", zone: "torso", material: "cloth", mass: 4, cost: [30, 0] },
  mail: { id: "mail", name: "Хауберк (кольчуга)", zone: "torso", material: "mail", mass: 10, cost: [60, 2] },
  breastplate: { id: "breastplate", name: "Латный нагрудник", zone: "torso", material: "plate", mass: 14, cost: [120, 3] },
  bracers: { id: "bracers", name: "Кожаные наручи", zone: "arms", material: "leather", mass: 0.8, cost: [20, 0] },
  vambraces: { id: "vambraces", name: "Латные наручи", zone: "arms", material: "plate", mass: 3, cost: [70, 2] },
  gloves: { id: "gloves", name: "Кожаные перчатки", zone: "hands", material: "leather", mass: 0.3, cost: [10, 0] },
  gauntlets: { id: "gauntlets", name: "Латные перчатки", zone: "hands", material: "plate", mass: 1.4, cost: [40, 1] },
  chausses: { id: "chausses", name: "Кольчужные чулки", zone: "legs", material: "mail", mass: 6, cost: [45, 1] },
  greaves: { id: "greaves", name: "Поножи", zone: "legs", material: "plate", mass: 7, cost: [85, 2] },
};

export interface RelicDef {
  id: string;
  name: string;
  desc: string;
  cost: [number, number];
}
export const RELICS: Record<string, RelicDef> = {
  ember: { id: "ember", name: "Негаснущий уголёк", desc: "Оружие горит дольше, раны от огня сильнее.", cost: [90, 2] },
  mirror: { id: "mirror", name: "Осколок зеркала", desc: "Двойник крепче и сильнее держит оружие.", cost: [90, 2] },
  bloodstone: { id: "bloodstone", name: "Кровавый камень", desc: "Кровотечение на 40% медленнее.", cost: [80, 2] },
};

export interface Ability {
  id: string;
  name: string;
  desc: string;
  cooldown: number;
}

export interface HeroDef {
  id: string;
  name: string;
  title: string;
  lore: string;
  weapon: string;
  secondary: string;
  armor: string[];
  strength: number;
  balance: number;
  speed: number;
  abilities: Ability[];
  treeStart: string;
  difficulty: string;
}

export const HEROES: Record<string, HeroDef> = {
  knight: {
    id: "knight", name: "Ардан", title: "Пепельный рыцарь", difficulty: "Простой",
    lore: "Последний из стражей сожжённого ордена. Его латы помнят каждый удар.",
    weapon: "longsword", secondary: "dagger", armor: ["kettle", "breastplate", "bracers", "gauntlets", "chausses"],
    strength: 1.15, balance: 1.2, speed: 0.95, treeStart: "b0",
    abilities: [
      { id: "root", name: "Железная стойка", desc: "6 с: вас почти невозможно опрокинуть.", cooldown: 22 },
      { id: "charge", name: "Таран плечом", desc: "Рывок всем весом, сбивает с ног.", cooldown: 14 },
    ],
  },
  pyro: {
    id: "pyro", name: "Морвен", title: "Кадильщица", difficulty: "Средний",
    lore: "Жгла мёртвых во время мора. Теперь огонь слушается только её.",
    weapon: "mace", secondary: "arming", armor: ["hood", "mail", "gloves", "bracers"],
    strength: 1, balance: 1, speed: 1, treeStart: "a0",
    abilities: [
      { id: "ignite", name: "Горючая смесь", desc: "Поджигает оружие: ожоги проходят сквозь щели доспеха.", cooldown: 18 },
      { id: "flask", name: "Склянка пламени", desc: "Бросок по дуге; оставляет горящую область.", cooldown: 12 },
    ],
  },
  witness: {
    id: "witness", name: "Вейл", title: "Свидетель Раскола", difficulty: "Очень высокий",
    lore: "Он видел себя умирающим и не дал отражению уйти.",
    weapon: "arming", secondary: "longsword", armor: ["hood", "gambeson", "bracers", "gloves"],
    strength: 0.95, balance: 0.95, speed: 1.08, treeStart: "s0",
    abilities: [
      { id: "double", name: "Расколоть тело", desc: "Создать или отозвать двойника. Tab — сменить тело.", cooldown: 25 },
      { id: "record", name: "Боевой отпечаток", desc: "Начать / закончить запись движений (до 6 с).", cooldown: 1 },
      { id: "replay", name: "Воспроизвести", desc: "Двойник повторяет отпечаток с задержкой 0,8 с.", cooldown: 4 },
      { id: "command", name: "Приказ", desc: "Двойник: держать позицию → атаковать → следовать.", cooldown: 0.5 },
    ],
  },
  hunter: {
    id: "hunter", name: "Гаррет", title: "Ловчий", difficulty: "Средний",
    lore: "Выслеживал гончих по пеплу, пока гончие не начали выслеживать его.",
    weapon: "spear", secondary: "dagger", armor: ["hood", "gambeson", "gloves"],
    strength: 1, balance: 0.95, speed: 1.12, treeStart: "m0",
    abilities: [
      { id: "trap", name: "Капкан", desc: "Ломает ногу неосторожному.", cooldown: 16 },
      { id: "knife", name: "Метательный нож", desc: "Физический снаряд по направлению взгляда.", cooldown: 6 },
    ],
  },
};

export interface Stats {
  strength: number;
  control: number;
  balance: number;
  speed: number;
  fatigue: number; // multiplier of fatigue gain
  recovery: number;
  carry: number; // reduces armour weight penalty
  bleed: number; // multiplier of own bleeding
  pierce: number;
  armorBreak: number;
  magic: number;
  grip: number;
  dash: number;
}

export interface TreeNode {
  id: string;
  branch: string;
  name: string;
  desc: string;
  x: number;
  y: number;
  keystone?: boolean;
  mods?: Partial<Stats>;
  flag?: string;
}

export const BRANCHES = [
  { id: "w", name: "Мастерство оружия", color: "#d9a441" },
  { id: "b", name: "Закалённое тело", color: "#a8b4c4" },
  { id: "r", name: "Кровавые ритуалы", color: "#c0392b" },
  { id: "a", name: "Тайные искусства", color: "#6c8cff" },
  { id: "o", name: "Тёмные обеты", color: "#9b59b6" },
  { id: "m", name: "Искусство движения", color: "#3fb98f" },
  { id: "s", name: "Реликвии", color: "#4fd1d9" },
];

type NodeSpec = [string, string, Partial<Stats>?, string?, boolean?];
const SPECS: Record<string, NodeSpec[]> = {
  w: [
    ["Хват мечника", "+10% контроль оружия", { control: 0.1 }],
    ["Острие", "+15% проникающих уколов", { pierce: 0.15 }],
    ["Крепкие пальцы", "Оружие труднее выбить", { grip: 0.35 }],
    ["Искусный дуэлянт", "+30% контроль на близкой дистанции, но −15% устойчивости", { control: 0.3, balance: -0.15 }, "duelist", true],
    ["Мастер разрушения", "Удары крушат доспех и щиты вдвое быстрее", { armorBreak: 1 }, undefined, true],
  ],
  b: [
    ["Крепкие ноги", "+12% устойчивость", { balance: 0.12 }],
    ["Жилы", "+10% сила", { strength: 0.1 }],
    ["Привычка к железу", "Доспех меньше тяготит", { carry: 0.25 }],
    ["Тяжёлая рука", "+30% сила, но −12% скорость и медленнее отдых", { strength: 0.3, speed: -0.12, recovery: -0.2 }, undefined, true],
    ["Железный корень", "+35% устойчивость", { balance: 0.35 }, undefined, true],
  ],
  r: [
    ["Густая кровь", "−20% кровотечение", { bleed: -0.2 }],
    ["Боль — учитель", "Меньше усталости", { fatigue: -0.12 }],
    ["Алая печать", "+15% сила ритуалов", { magic: 0.15 }],
    ["Кровавый обет", "Способности откатываются за счёт вашей крови вдвое быстрее", {}, "bloodvow", true],
    ["Последнее дыхание", "Чем тяжелее раны, тем сильнее и быстрее руки", {}, "lastbreath", true],
  ],
  a: [
    ["Искра", "+15% сила стихий", { magic: 0.15 }],
    ["Сосредоточение", "Быстрее восстановление дыхания", { recovery: 0.2 }],
    ["Пепельное знание", "+20% сила стихий", { magic: 0.2 }],
    ["Ритуалист", "Откат способностей −25%", {}, "ritualist", true],
    ["Огненный кровоток", "Ваши удары всегда обжигают, но +25% усталость", { fatigue: 0.25 }, "emberblood", true],
  ],
  o: [
    ["Клятва молчания", "Шум слышен гончим вдвое хуже", {}, "quiet"],
    ["Проклятая сталь", "+10% сила", { strength: 0.1 }],
    ["Жатва", "+50% праха за убийства", {}, "reaper"],
    ["Обет палача", "Отсечения даются легче, ваши раны кровят сильнее", { bleed: 0.3 }, "executioner", true],
    ["Неотпущенный", "Один раз за жизнь переживаете смертельную рану", {}, "undying", true],
  ],
  m: [
    ["Лёгкий шаг", "+8% скорость", { speed: 0.08 }],
    ["Уклонение", "Рывок мощнее", { dash: 0.3 }],
    ["Ровное дыхание", "−15% усталость", { fatigue: -0.15 }],
    ["Тень движения", "Рывок почти не утомляет и дальше", { dash: 0.4 }, "shadowstep", true],
    ["Мастер дистанции", "+12% скорость и +10% контроль", { speed: 0.12, control: 0.1 }, undefined, true],
  ],
  s: [
    ["Чутьё", "Железо добывается вдвое", {}, "miner"],
    ["Оценщик", "Кузнец берёт на 25% меньше праха", {}, "haggler"],
    ["Наследие", "+10% контроль и сила ритуалов", { control: 0.1, magic: 0.1 }],
    ["Хранитель реликвий", "Можно нести две реликвии", {}, "tworelics", true],
    ["Живой клинок", "Оружие не ломается и реже застревает", {}, "livingblade", true],
  ],
};

export const TREE: TreeNode[] = BRANCHES.flatMap((b, bi) => {
  const angle = (bi / BRANCHES.length) * Math.PI * 2 - Math.PI / 2;
  // Layout: 0 -> 1 -> 2, then fork into two keystones.
  const layout = [
    [1.0, 0],
    [1.75, -0.16],
    [2.5, 0.05],
    [3.35, -0.2],
    [3.35, 0.24],
  ];
  return SPECS[b.id].map(([name, desc, mods, flag, keystone], i) => ({
    id: `${b.id}${i}`,
    branch: b.id,
    name,
    desc,
    mods,
    flag,
    keystone,
    x: Math.cos(angle + layout[i][1]) * layout[i][0] * 100,
    y: Math.sin(angle + layout[i][1]) * layout[i][0] * 100,
  }));
});

export const TREE_LINKS: [string, string][] = [
  ...BRANCHES.flatMap((b) => [
    [`${b.id}0`, `${b.id}1`],
    [`${b.id}1`, `${b.id}2`],
    [`${b.id}2`, `${b.id}3`],
    [`${b.id}2`, `${b.id}4`],
  ] as [string, string][]),
  // inner ring joins neighbouring branches
  ...BRANCHES.map((b, i) => [`${b.id}0`, `${BRANCHES[(i + 1) % BRANCHES.length].id}0`] as [string, string]),
];

export function canAllocate(owned: Set<string>, start: string, id: string) {
  if (owned.has(id)) return false;
  if (id === start) return true;
  return TREE_LINKS.some(([a, b]) => (a === id && owned.has(b)) || (b === id && owned.has(a)));
}

/** A node can be refunded if every other node stays connected to the start. */
export function canRefund(owned: Set<string>, start: string, id: string) {
  if (!owned.has(id)) return false;
  const rest = new Set(owned);
  rest.delete(id);
  if (rest.size === 0) return true;
  if (!rest.has(start)) return false;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const [a, b] of TREE_LINKS) {
      const next = a === cur ? b : b === cur ? a : null;
      if (next && rest.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size === rest.size;
}
