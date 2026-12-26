import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = path.resolve(APP_ROOT, '..')
const STORIES_DIR = path.join(REPO_ROOT, 'stories')
const OUT_DIR = path.join(APP_ROOT, 'public', 'stories')

/**
 * @param {string} md
 * @param {string} slug
 * @param {string} source
 */
export function parseStoryMarkdown(md, slug, source) {
  const titleLine = md.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? slug
  const label = titleLine.match(/^([^·]+?)·/)?.[1]?.trim() ?? ''
  const title = titleLine.match(/·\s*([^（·]+?)\s*（/)?.[1]?.trim() ?? titleLine
  const titleZh = titleLine.match(/（([^）]+)）/)?.[1]?.trim() ?? ''
  const version = titleLine.match(/·\s*(v\d+)\s*$/i)?.[1] ?? ''

  const quotes = [...md.matchAll(/^>\s*(.+?)\s*$/gm)].map((m) => m[1].replace(/\s+$/, ''))
  const scene = stripLabel(quotes.find((q) => q.startsWith('场景：')) ?? '', '场景：')
  const structure = stripLabel(quotes.find((q) => q.startsWith('结构：')) ?? '', '结构：')
  const notes = quotes.find((q) => q.startsWith('篇幅：')) ?? quotes.filter((q) => !q.startsWith('场景：') && !q.startsWith('结构：')).join(' ')

  const body = md.split(/^##\s+/m)[0]
  const pages = []
  const pageRe = /###\s+(P(\d+))\s*\n([\s\S]*?)(?=\n###\s+P\d+|\s*$)/g

  let match
  while ((match = pageRe.exec(body)) !== null) {
    const id = match[1]
    const index = Number(match[2])
    const block = match[3]
      .split('\n')
      .filter((line) => line.trim() !== '---')
      .join('\n')
      .trim()
    const fields = parsePageFields(block)
    const { en, zh } = splitEnZh(fields['正文'] ?? '')
    const focus = parseFocus(fields['辅词'] ?? '')
    const highlights = [...en.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1])
    const knowledge = fields['知识点'] ?? ''
    const explicitGloss = fields['释义'] ?? ''
    const learnItems = buildLearnItems({
      slug,
      highlights,
      focusWord: focus.focusWord,
      focusRaw: focus.focusRaw,
      knowledge,
      explicitGloss,
      zh,
    })
    const primary = learnItems[0]

    pages.push({
      id,
      index,
      en,
      zh,
      pattern: fields['主练句式'] ?? '',
      focusWord: focus.focusWord,
      focusNote: focus.focusNote,
      focusRaw: focus.focusRaw,
      knowledge,
      gloss: primary?.gloss ?? '',
      highlights,
      learnItems,
      image: existingPageImage(slug, index),
      audioEn: existingAudio(slug, id, 'en'),
    })
  }

  pages.sort((a, b) => a.index - b.index)

  return {
    id: slug,
    title,
    titleZh,
    version,
    label,
    scene,
    structure,
    notes,
    source,
    pageCount: pages.length,
    pages,
  }
}

function stripLabel(text, label) {
  return text.startsWith(label) ? text.slice(label.length).trim() : text
}

/** @param {string} slug @param {string} pageId @param {'en' | 'zh'} lang */
export function pageAudioRel(slug, pageId, lang) {
  return `audio/${slug}/${String(pageId).toLowerCase()}-${lang}.mp3`
}

/** @param {string} outFile */
function loadExistingPages(outFile) {
  try {
    const saved = JSON.parse(fs.readFileSync(outFile, 'utf8'))
    return new Map((saved.pages ?? []).map((page) => [page.id, page]))
  } catch {
    return new Map()
  }
}

/** @returns {Record<string, Record<string, [string, string]>>} */
function loadCuratedPhrases() {
  const file = path.join(STORIES_DIR, 'phrases.json')
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Apply curated 2-6 word key phrases (`phrase` / `phraseZh`) from stories/phrases.json
 * into each story JSON. Refuses silent whole-page sentence fallback so future stories stay clean.
 * @param {{ id: string, pages: Array<Record<string, unknown>> }} story
 * @param {Map<string, Record<string, unknown>>} existingById
 */
function applyPhraseFields(story, existingById = new Map()) {
  const curatedByStory = loadCuratedPhrases()[story.id] ?? {}
  for (const page of story.pages ?? []) {
    delete page.audioPhrase
    const curated = curatedByStory[String(page.id)]
    const fromExisting = existingById.get(page.id) ?? {}
    const phrase = String(
      (Array.isArray(curated) ? curated[0] : undefined) ?? page.phrase ?? fromExisting.phrase ?? '',
    ).trim()
    const phraseZh = String(
      (Array.isArray(curated) ? curated[1] : undefined) ?? page.phraseZh ?? fromExisting.phraseZh ?? '',
    ).trim()
    if (!phrase) {
      throw new Error(`Missing curated key phrase for ${story.id} ${page.id} (add it to stories/phrases.json)`)
    }
    page.phrase = phrase
    page.phraseZh = phraseZh
  }
}

/**
 * Short zh glosses derived from Flag in the Fog 正文中文 / 辅词 / 知识点.
 * Used only when the page has no 释义: and notes do not already give a meaning.
 */
export const STORY_WORD_GLOSS = {
  map: '地图',
  flag: '旗子',
  fog: '雾',
  sand: '沙子',
  rock: '石头',
  box: '盒子',
  tin: '铁盒',
  rat: '老鼠',
  bag: '袋子',
  hill: '小山',
  den: '洞穴',
  sack: '空袋子',
  bun: '小面包',
  lock: '锁',
  key: '钥匙',
  cub: '小豹子',
  log: '圆木',
  wet: '湿的',
  rug: '小毯子',
  spots: '斑点',
  spot: '斑点',
  nap: '小睡',
  mom: '妈妈',
  bug: '瓢虫',
  mug: '杯子',
  dots: '圆点',
  egg: '蛋',
  fish: '鱼',
  river: '小河',
  fence: '篱笆',
  hug: '拥抱',
  glad: '开心',
  pup: '小狗',
  pups: '小狗',
  cup: '杯子',
  cups: '杯子',
  pig: '小猪',
  wig: '假发',
  fig: '无花果',
  figs: '无花果',
  cat: '小猫',
  hat: '帽子',
  hats: '帽子',
  pen: '彩笔',
  pens: '彩笔',
  pad: '画本',
  sock: '袜子',
  pin: '图钉',
  pins: '图钉',
  cab: '出租车',
  rocks: '石头',
  twig: '小树枝',
  dot: '圆点',
  hen: '母鸡',
  bed: '小床',
  pet: '宠物',
  leg: '腿',
  gum: '口香糖',
  tag: '标签',
  gift: '礼物',
  rag: '旧布',
  hit: '击中',
  bat: '球棒',
  mitt: '棒球手套',
  win: '赢',
  dad: '爸爸',
  tug: '拉',
  lizard: '沙蜥',
  hut: '小屋',
  ant: '蚂蚁',
  deck: '木平台',
  web: '蜘蛛网',
  well: '水井',
  fox: '狐狸',
  wink: '眨眼',
  wag: '摇尾巴',
  desk: '书桌',
  wok: '炒锅',
  tent: '帐篷',
  jam: '果酱',
  jug: '大水壶',
  dip: '蘸',
  tip: '倾斜',
  sip: '啜一口',
  cap: '帽子',
  tap: '轻敲',
  hot: '热',
  rip: '撕破',
  sad: '难过',
  trap: '小陷阱',
  jet: '喷柱',
  clap: '拍手',
  jog: '慢跑',
  camp: '营地',
  pond: '池塘',
  plum: '李子',
  milk: '牛奶',
  drum: '鼓',
  lamp: '露营灯',
  plant: '植物',
  frog: '青蛙',
  jump: '跳',
  swim: '游泳',
  crab: '螃蟹',
  spin: '旋转',
  skip: '蹦跳',
  nest: '鸟巢',
  hand: '手',
  // Story 8: shop-by-the-ship
  ball: '球',
  bell: '铃铛',
  wall: '墙',
  doll: '玩偶',
  dress: '连衣裙',
  grass: '草地',
  duck: '鸭子',
  clock: '时钟',
  truck: '卡车',
  shell: '贝壳',
  ship: '大船',
  shop: '商店',
  brush: '刷子',
  bath: '洗澡',
  path: '小路',
  // Story 9: band-on-the-bench
  chick: '小鸡',
  bench: '长椅',
  lunch: '午餐',
  chip: '薯条',
  chin: '下巴',
  king: '国王',
  ring: '戒指',
  wing: '翅膀',
  swing: '秋千',
  sing: '唱歌',
  pink: '粉色',
  drink: '饮料',
  sink: '水槽',
  bank: '河岸',
  whisk: '打蛋器',
  // Story 10: cake-by-the-lake
  cake: '蛋糕',
  bake: '烘焙',
  plate: '盘子',
  grape: '葡萄',
  game: '游戏',
  lake: '湖',
  gate: '大门',
  wave: '挥手',
  bike: '自行车',
  kite: '风筝',
  lime: '青柠',
  smile: '微笑',
  slide: '滑梯',
  hide: '躲藏',
  pine: '松树',
  // Story 11: tune-at-home
  home: '家',
  bone: '骨头',
  cone: '甜筒',
  nose: '鼻子',
  rose: '玫瑰',
  rope: '绳子',
  stone: '石头',
  phone: '电话',
  note: '便条',
  globe: '地球仪',
  cube: '方块',
  tube: '圆管',
  flute: '长笛',
  cute: '可爱的',
  whale: '鲸鱼',
  // Story 12: prince-on-stage
  rice: '米饭',
  mice: '老鼠们',
  ice: '冰',
  face: '脸',
  race: '赛跑',
  slice: '一片',
  space: '太空',
  juice: '果汁',
  prince: '王子',
  dance: '跳舞',
  cage: '笼子',
  page: '书页',
  stage: '舞台',
  huge: '巨大的',
  orange: '橙子',
  // Story 13: sunset-picnic
  cupcake: '纸杯蛋糕',
  pancake: '煎饼',
  sunset: '日落',
  sunshine: '阳光',
  backpack: '双肩包',
  lunchbox: '午餐盒',
  sandbox: '沙坑',
  milkshake: '奶昔',
  windmill: '风车',
  hotdog: '热狗',
  handbag: '手提包',
  robot: '机器人',
  tiger: '老虎',
  spider: '蜘蛛',
  lemon: '柠檬',
  // Story 14: sunny-bridge-fair
  watch: '手表',
  catch: '接住',
  bridge: '桥',
  badge: '徽章',
  cold: '冷的',
  gold: '金色',
  sky: '天空',
  fly: '飞',
  happy: '开心的',
  sunny: '晴朗的',
  candy: '糖果',
  apple: '苹果',
  table: '桌子',
  bubble: '泡泡',
  puzzle: '拼图',
  // Story 15: stars-at-the-farm
  star: '星星',
  car: '汽车',
  park: '公园',
  farm: '农场',
  barn: '谷仓',
  shark: '鲨鱼',
  corn: '玉米',
  horse: '马',
  fork: '叉子',
  store: '商店',
  bird: '小鸟',
  shirt: '衬衫',
  skirt: '短裙',
  turtle: '乌龟',
  nurse: '护士',
  // Story 16: rain-train-to-the-beach
  rain: '雨',
  train: '火车',
  tail: '尾巴',
  snail: '蜗牛',
  day: '白天',
  play: '玩耍',
  tree: '树',
  bee: '蜜蜂',
  sheep: '绵羊',
  beach: '海滩',
  peach: '桃子',
  leaf: '树叶',
  boat: '小船',
  coat: '外套',
  snow: '雪',
  // Story 17: moonlight-pie-camp
  night: '夜晚',
  light: '灯光',
  pie: '馅饼',
  book: '书',
  foot: '脚',
  wood: '木头',
  hook: '挂钩',
  moon: '月亮',
  spoon: '勺子',
  boot: '靴子',
  zoo: '动物园',
  pool: '泳池',
  food: '食物',
  fruit: '水果',
  glue: '胶水',
  // Story 18: crown-at-the-fair
  paw: '爪子',
  draw: '画画',
  straw: '吸管',
  bread: '面包',
  head: '头',
  feather: '羽毛',
  coin: '硬币',
  soil: '泥土',
  toy: '玩具',
  boy: '男孩',
  cloud: '云',
  house: '房子',
  mouse: '老鼠',
  cow: '奶牛',
  crown: '皇冠',
  // Story 19: castle-on-the-cliff
  knight: '骑士',
  knot: '绳结',
  knee: '膝盖',
  knob: '门把手',
  wrist: '手腕',
  wreath: '花环',
  wrap: '包装',
  write: '写字',
  lamb: '小羊羔',
  comb: '梳子',
  thumb: '大拇指',
  crumb: '面包屑',
  climb: '攀爬',
  cliff: '悬崖',
  castle: '城堡',
  // Story 20: star-island-parade
  unpack: '打开行李',
  unlock: '开锁',
  untie: '解开',
  rebuild: '重建',
  repaint: '重涂',
  colorful: '五彩的',
  cheerful: '欢快的',
  helpful: '乐于助人的',
  playful: '爱玩的',
  island: '海岛',
  parade: '巡游',
  balloon: '气球',
  ribbon: '丝带',
  lantern: '灯笼',
  rainbow: '彩虹',
  // Story 21: secret-of-the-lighthouse
  lighthouse: '灯塔',
  pier: '栈桥',
  otter: '海獭',
  spyglass: '望远镜',
  harbor: '海港',
  signal: '信号',
  mirror: '镜子',
  stairs: '楼梯',
  beam: '光束',
  anchor: '船锚',
  sailor: '水手',
  cave: '洞穴',
  rescue: '救援',
  flash: '闪光',
  compass: '罗盘',
  // Story 22: the-clockwork-owl
  owl: '猫头鹰',
  gear: '齿轮',
  spring: '弹簧',
  wrench: '扳手',
  attic: '阁楼',
  bolt: '螺栓',
  tick: '滴答声',
  dial: '表盘',
  hammer: '锤子',
  magnet: '磁铁',
  broom: '扫帚',
  teacup: '茶杯',
  drawer: '抽屉',
  spark: '火花',
  shelf: '架子',
  // Story 23: echo-in-the-crystal-cave
  crystal: '水晶',
  echo: '回声',
  tunnel: '隧道',
  torch: '手电筒',
  chime: '风铃',
  stream: '溪流',
  moss: '苔藓',
  pebble: '鹅卵石',
  helmet: '头盔',
  prism: '棱镜',
  gem: '宝石',
  shadow: '阴影',
  ledge: '岩架',
  glow: '微光',
  roost: '栖息地',
  // Story 24: the-midnight-bakery-race
  oven: '烤箱',
  flour: '面粉',
  dough: '面团',
  apron: '围裙',
  butter: '黄油',
  sugar: '糖',
  mixer: '搅拌机',
  loaf: '面包',
  pretzel: '椒盐卷饼',
  berry: '莓果',
  timer: '计时器',
  tray: '烤盘',
  icing: '糖霜',
  recipe: '食谱',
  trophy: '奖杯',
  // Story 25: snow-fox-express
  sled: '雪橇',
  scarf: '围巾',
  cabin: '木屋',
  frost: '寒霜',
  glacier: '冰川',
  cable: '缆绳',
  soup: '热汤',
  mitten: '连指手套',
  icicle: '冰柱',
  aurora: '极光',
  peak: '山峰',
  blanket: '毛毯',
  thermos: '保温瓶',
  shovel: '雪铲',
  beacon: '信标',
  // Story 26: garden-of-giant-pumpkins
  pumpkin: '南瓜',
  sprout: '嫩芽',
  vine: '藤蔓',
  seed: '种子',
  compost: '堆肥',
  trowel: '园艺铲',
  bucket: '水桶',
  wheel: '车轮',
  greenhouse: '温室',
  radish: '萝卜',
  worm: '蚯蚓',
  puddle: '水洼',
  barrel: '木桶',
  harvest: '丰收',
  wagon: '拖车',
  // Story 27: coral-reef-postal-boat
  coral: '珊瑚',
  octopus: '章鱼',
  letter: '信件',
  stamp: '邮票',
  mailbox: '邮箱',
  kelp: '海带',
  dolphin: '海豚',
  starfish: '海星',
  oyster: '牡蛎',
  pearl: '珍珠',
  envelope: '信封',
  seahorse: '海马',
  rudder: '船舵',
  parcel: '包裹',
  diver: '潜水员',
  // Story 28: paper-plane-olympics
  glider: '滑翔机',
  fold: '折叠',
  launch: '发射',
  runway: '跑道',
  breeze: '微风',
  chalk: '粉笔',
  medal: '奖牌',
  whistle: '哨子',
  stadium: '运动场',
  paper: '纸',
  dart: '飞镖',
  target: '靶心',
  ruler: '尺子',
  score: '分数',
  soar: '翱翔',
  // Story 29: shadow-puppet-theater
  puppet: '木偶',
  curtain: '帷幕',
  sheet: '床单',
  thunder: '雷声',
  storm: '暴风雨',
  candle: '蜡烛',
  dragon: '龙',
  kitten: '小猫',
  applause: '掌声',
  script: '剧本',
  screen: '幕布',
  mask: '面具',
  magic: '魔力',
  pillow: '枕头',
  encore: '安可',
  // Story 30: sky-map-over-star-island (S3 Finale)
  basket: '吊篮',
  burner: '燃烧器',
  horizon: '地平线',
  valley: '山谷',
  volcano: '火山',
  meadow: '草地',
  coast: '海岸',
  drift: '漂浮',
  banner: '横幅',
  voyage: '航行',
  panorama: '全景',
  sketch: '素描',
  journal: '日记本',
  summit: '峰顶',
  memory: '回忆',
}

const IRREGULAR_LEMMAS = {
  pins: 'pin',
}

/**
 * Card / audio / image use the lemma. Sentence highlights stay on the surface form.
 * @param {string} word
 */
export function toLemma(word) {
  const key = String(word ?? '').trim().toLowerCase()
  if (!key) return ''
  if (IRREGULAR_LEMMAS[key]) return IRREGULAR_LEMMAS[key]
  if (key.length > 3 && key.endsWith('s') && !key.endsWith('ss')) {
    const stem = key.slice(0, -1)
    if (Object.prototype.hasOwnProperty.call(STORY_WORD_GLOSS, stem)) return stem
  }
  return key
}

const META_NOTE =
  /第\s*\d+\s*章|第\s*\d+\s*课|回调|不加粗|下页|词包|疑问|存在句|听辨|方位|线索|场景|对比|顶格|复现|同课|请求|商量|和解|礼貌|交接|感叹|收束|发现|闭环/

/** @param {string} focusWord */
export function splitFocusWords(focusWord) {
  if (!focusWord) return []
  return focusWord
    .split(/\s*\/\s*/)
    .map((part) =>
      part
        .replace(/道具|回调|不加粗/g, '')
        .replace(/[^\p{L}'-]+/gu, ' ')
        .trim(),
    )
    .filter((word) => /^[A-Za-z][A-Za-z'\- ]{0,24}$/.test(word))
}

/**
 * @param {{ word: string, focusRaw?: string, knowledge?: string, explicitGloss?: string, zh?: string }} input
 */
export function deriveGloss({ word, focusRaw = '', knowledge = '', explicitGloss = '', zh = '' }) {
  const trimmed = String(explicitGloss ?? '').trim()
  if (trimmed) return trimmed

  const key = toLemma(word)
  if (!key) return ''

  const fromFocus = glossFromLabeledNote(key, focusRaw)
  if (fromFocus) return fromFocus

  const fromKnowledge = glossFromKnowledge(key, knowledge)
  if (fromKnowledge) return fromKnowledge

  const fromZh = glossFromPageZh(key, zh)
  if (fromZh) return fromZh

  return STORY_WORD_GLOSS[key] ?? ''
}

/** Strip markdown bold markers so TTS reads the spoken sentence. */
export function plainSpeakText(text) {
  return String(text ?? '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

const IMAGE_EXTS = ['.webp', '.png', '.jpg', '.jpeg']

/** @param {string} slug @param {number} index */
function existingPageImage(slug, index) {
  const page = `p${String(index).padStart(2, '0')}`
  for (const ext of IMAGE_EXTS) {
    const found = existingRel(`images/${slug}/${page}${ext}`)
    if (found) return found
  }
  return null
}

/** @param {string} slug @param {string} pageId @param {'en' | 'zh'} lang */
function existingAudio(slug, pageId, lang) {
  const rel = pageAudioRel(slug, pageId, lang)
  return existingRel(rel)
}

/** @param {string} slug @param {string} word */
function existingWordImage(slug, word) {
  const key = String(word ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!key) return null
  for (const ext of IMAGE_EXTS) {
    const found = existingRel(`images/${slug}/words/${key}${ext}`)
    if (found) return found
  }
  return null
}

/** @param {Record<string, unknown>} story */
function applyExistingMedia(story) {
  const slug = String(story.id ?? '')
  for (const page of story.pages ?? []) {
    page.image = existingPageImage(slug, page.index)
    page.audioEn = existingAudio(slug, page.id, 'en')
    page.audioZh = existingAudio(slug, page.id, 'zh')
    for (const item of page.learnItems ?? []) {
      item.image = existingWordImage(slug, item.word)
      delete item.audioWord
    }
    delete page.audioWord
    delete page.audioPhrase
  }
}

/** @param {string} rel */
function existingRel(rel) {
  const abs = path.join(APP_ROOT, 'public', rel)
  try {
    return fs.statSync(abs).size > 0 ? rel : null
  } catch {
    return null
  }
}

/**
 * @param {{
 *   slug: string
 *   highlights: string[]
 *   focusWord: string
 *   focusRaw: string
 *   knowledge: string
 *   explicitGloss: string
 *   zh: string
 * }} input
 */
function buildLearnItems({ slug, highlights, focusWord, focusRaw, knowledge, explicitGloss, zh }) {
  const seen = new Set()
  const words = []
  for (const raw of [...highlights, ...splitFocusWords(focusWord)]) {
    const lemma = toLemma(raw)
    if (!lemma || seen.has(lemma)) continue
    seen.add(lemma)
    words.push(lemma)
  }

  return words
    .map((word, index) => {
      const gloss = deriveGloss({
        word,
        focusRaw,
        knowledge,
        explicitGloss: index === 0 ? explicitGloss : '',
        zh,
      })
      return {
        word,
        gloss,
        image: existingWordImage(slug, word),
      }
    })
    .filter((item) => item.gloss)
}

/** @param {Record<string, unknown>} story */
function applyLearnItemLemmas(story) {
  const slug = String(story.id ?? '')
  for (const page of story.pages ?? []) {
    const seen = new Set()
    const items = []
    for (const item of page.learnItems ?? []) {
      const lemma = toLemma(item.word)
      if (!lemma || seen.has(lemma)) continue
      seen.add(lemma)
      const gloss = STORY_WORD_GLOSS[lemma] || String(item.gloss ?? '').trim()
      if (!gloss) continue
      items.push({
        word: lemma,
        gloss,
        image: existingWordImage(slug, lemma),
      })
    }
    page.learnItems = items
    if (items[0]?.gloss) page.gloss = items[0].gloss
  }
}

/** @param {string} word @param {string} raw */
function glossFromLabeledNote(word, raw) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = raw.match(new RegExp(`${escaped}[^/；;]*（([^）]+)）`, 'i'))
  const note = match?.[1]?.trim() ?? ''
  if (!note || META_NOTE.test(note) || !/[\u4e00-\u9fff]/.test(note)) return ''
  return shortZh(note)
}

/** @param {string} word @param {string} knowledge */
function glossFromKnowledge(word, knowledge) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = knowledge.match(
    new RegExp(`(?:^|[；;、/]\\s*)${escaped}\\s+([\\u4e00-\\u9fff]{1,6})`, 'i'),
  )
  const note = match?.[1]?.trim() ?? ''
  if (!note || META_NOTE.test(note) || /^[与的在是再和]/.test(note)) return ''
  return shortZh(note)
}

/** @param {string} word @param {string} zh */
function glossFromPageZh(word, zh) {
  const fallback = STORY_WORD_GLOSS[word.toLowerCase()]
  if (!fallback || !zh) return ''
  if (zh.includes(fallback)) return fallback
  const shorter = fallback.replace(/^(小|空|大)/, '')
  if (shorter && zh.includes(shorter)) return fallback
  return ''
}

/** @param {string} text */
function shortZh(text) {
  return text
    .replace(/[，。；、].*$/, '')
    .replace(/\s+/g, '')
    .slice(0, 8)
}

/**
 * @param {string} block
 * @returns {Record<string, string>}
 */
function parsePageFields(block) {
  const fields = {}
  const lines = block.split('\n')
  let current = ''
  for (const line of lines) {
    const labeled = line.match(/^([^:：]{1,20})[:：]\s*(.*)$/)
    if (labeled) {
      current = labeled[1].trim()
      fields[current] = labeled[2].trim()
    } else if (current) {
      fields[current] = `${fields[current]} ${line.trim()}`.trim()
    }
  }
  return fields
}

function splitEnZh(正文) {
  const m = 正文.match(/^(.*)（([^）]*)）\s*$/)
  if (!m) {
    return { en: 正文.trim(), zh: '' }
  }
  return { en: m[1].trim(), zh: m[2].trim() }
}

function parseFocus(raw) {
  const focusRaw = raw.trim()
  if (!focusRaw || focusRaw === '—' || focusRaw.startsWith('—')) {
    const notes = [...focusRaw.matchAll(/（([^）]*)）/g)].map((m) => m[1])
    return { focusWord: '', focusNote: notes.join('；'), focusRaw }
  }
  const notes = [...focusRaw.matchAll(/（([^）]*)）/g)].map((m) => m[1])
  const word = focusRaw
    .replace(/（[^）]*）/g, '')
    .replace(/；/g, ' / ')
    .replace(/\s+\/\s+/g, ' / ')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return { focusWord: word, focusNote: notes.join('；'), focusRaw }
}

const STORY_ORDER = [
  'flag-in-the-fog',
  'spot-the-cub',
  'a-lot-of-dots',
  'the-big-tug',
  'one-hundred-steps',
  'mia-can-cook',
  'camp-by-the-pond',
  'shop-by-the-ship',
  'band-on-the-bench',
  'cake-by-the-lake',
  'tune-at-home',
  'prince-on-stage',
  'sunset-picnic',
  'sunny-bridge-fair',
  'stars-at-the-farm',
  'rain-train-to-the-beach',
  'moonlight-pie-camp',
  'crown-at-the-fair',
  'castle-on-the-cliff',
  'star-island-parade',
  'secret-of-the-lighthouse',
  'the-clockwork-owl',
  'echo-in-the-crystal-cave',
  'the-midnight-bakery-race',
  'snow-fox-express',
  'garden-of-giant-pumpkins',
  'coral-reef-postal-boat',
  'paper-plane-olympics',
  'shadow-puppet-theater',
  'sky-map-over-star-island',
]
const STORY_PAGE_COUNTS = {
  'flag-in-the-fog': 22,
  'spot-the-cub': 23,
  'a-lot-of-dots': 24,
  'the-big-tug': 25,
  'one-hundred-steps': 24,
  'mia-can-cook': 24,
  'camp-by-the-pond': 24,
  'shop-by-the-ship': 24,
  'band-on-the-bench': 24,
  'cake-by-the-lake': 24,
  'tune-at-home': 24,
  'prince-on-stage': 24,
  'sunset-picnic': 24,
  'sunny-bridge-fair': 24,
  'stars-at-the-farm': 24,
  'rain-train-to-the-beach': 24,
  'moonlight-pie-camp': 24,
  'crown-at-the-fair': 24,
  'castle-on-the-cliff': 24,
  'star-island-parade': 24,
  'secret-of-the-lighthouse': 24,
  'the-clockwork-owl': 24,
  'echo-in-the-crystal-cave': 24,
  'the-midnight-bakery-race': 24,
  'snow-fox-express': 24,
  'garden-of-giant-pumpkins': 24,
  'coral-reef-postal-boat': 24,
  'paper-plane-olympics': 24,
  'shadow-puppet-theater': 24,
  'sky-map-over-star-island': 24,
}
const STORY_TAGS = {
  'camp-by-the-pond': 'S2 · Blends',
  'shop-by-the-ship': 'S2 · Digraphs',
  'band-on-the-bench': 'S2 · Digraphs',
  'cake-by-the-lake': 'S2 · Magic E',
  'tune-at-home': 'S2 · Magic E',
  'prince-on-stage': 'S2 · Soft C/G',
  'sunset-picnic': 'S2 · Syllables',
  'sunny-bridge-fair': 'S2 · Endings',
  'stars-at-the-farm': 'S2 · Bossy R',
  'rain-train-to-the-beach': 'S2 · Vowel Teams',
  'moonlight-pie-camp': 'S2 · Vowel Teams',
  'crown-at-the-fair': 'S2 · Diphthongs',
  'castle-on-the-cliff': 'S2 · Silent',
  'star-island-parade': 'S2 · Finale',
  'secret-of-the-lighthouse': 'S3 · Mystery',
  'the-clockwork-owl': 'S3 · Invention',
  'echo-in-the-crystal-cave': 'S3 · Explore',
  'the-midnight-bakery-race': 'S3 · Cooking',
  'snow-fox-express': 'S3 · Winter',
  'garden-of-giant-pumpkins': 'S3 · Science',
  'coral-reef-postal-boat': 'S3 · Ocean',
  'paper-plane-olympics': 'S3 · Sports',
  'shadow-puppet-theater': 'S3 · Theater',
  'sky-map-over-star-island': 'S3 · Finale',
}

/** Story ids in index.json order. */
function orderedStoryIds(stories) {
  const ids = stories.map((story) => story.id)
  const extra = ids.filter((id) => !STORY_ORDER.includes(id))
  return [...STORY_ORDER.filter((id) => ids.includes(id)), ...extra]
}

/**
 * summarySkipWords: word-card words (lemmas) a story shares with any EARLIER
 * story in index order. The summary page hides them; page text still opens them.
 * @param {Array<{ id: string, pages: Array<{ learnItems?: Array<{ word: string }> }>, summarySkipWords?: string[] }>} stories
 */
export function applySummarySkipWords(stories) {
  const byId = new Map(stories.map((story) => [story.id, story]))
  const seenBefore = new Set()
  for (const id of orderedStoryIds(stories)) {
    const story = byId.get(id)
    const words = []
    for (const page of story.pages ?? []) {
      for (const item of page.learnItems ?? []) {
        const key = String(item.word ?? '').trim().toLowerCase()
        if (key && !words.includes(key)) words.push(key)
      }
    }
    story.summarySkipWords = words.filter((word) => seenBefore.has(word))
    for (const word of words) seenBefore.add(word)
  }
}

function writeStoriesIndex(stories) {
  const byId = new Map(stories.map((story) => [story.id, story]))
  const ordered = orderedStoryIds(stories)
  const index = ordered.map((id) => {
    const story = byId.get(id)
    const tag = String(STORY_TAGS[id] ?? '').trim()
    /** @type {{ id: string, title: string, titleZh: string, pageCount: number, tag?: string, interactive?: boolean }} */
    const entry = {
      id: story.id,
      title: story.title,
      titleZh: story.titleZh || '',
      pageCount: story.pageCount,
    }
    if (tag) entry.tag = tag
    const interactionFile = path.join(OUT_DIR, 'interactions', `${story.id}.json`)
    if (fs.existsSync(interactionFile) && fs.statSync(interactionFile).size > 0) {
      entry.interactive = true
    }
    return entry
  })
  const outFile = path.join(OUT_DIR, 'index.json')
  fs.writeFileSync(outFile, `${JSON.stringify(index, null, 2)}\n`)
  return outFile
}

export function parseAndWriteStories() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const files = fs.readdirSync(STORIES_DIR).filter((name) => name.endsWith('.md'))
  if (files.length === 0) {
    throw new Error(`No markdown stories in ${STORIES_DIR}`)
  }

  const written = []
  const catalog = []
  for (const file of files) {
    const slug = file.replace(/\.md$/, '')
    const source = `stories/${file}`
    const md = fs.readFileSync(path.join(STORIES_DIR, file), 'utf8')
    const story = parseStoryMarkdown(md, slug, source)
    const expected = STORY_PAGE_COUNTS[slug]
    if (expected && story.pageCount !== expected) {
      throw new Error(`Expected ${expected} pages for ${slug}, got ${story.pageCount}`)
    }
    const outFile = path.join(OUT_DIR, `${slug}.json`)
    const existingById = loadExistingPages(outFile)
    let saved = story
    const keepHandJson = slug === 'spot-the-cub' && fs.existsSync(outFile)
    if (keepHandJson) {
      saved = JSON.parse(fs.readFileSync(outFile, 'utf8'))
      if (!saved?.pages || saved.pages.length !== story.pageCount) {
        throw new Error(`Kept ${slug}.json page count mismatch`)
      }
    }
    applyLearnItemLemmas(saved)
    applyExistingMedia(saved)
    applyPhraseFields(saved, existingById)
    catalog.push(saved)
    written.push({ slug, pageCount: saved.pageCount, outFile })
  }
  applySummarySkipWords(catalog)
  for (let i = 0; i < catalog.length; i += 1) {
    fs.writeFileSync(written[i].outFile, `${JSON.stringify(catalog[i], null, 2)}\n`)
  }
  writeStoriesIndex(catalog)
  return written
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const written = parseAndWriteStories()
  for (const item of written) {
    console.log(`Wrote ${item.slug} (${item.pageCount} pages)`)
  }
}
