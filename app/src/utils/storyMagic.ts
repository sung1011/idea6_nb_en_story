import type { LearnItem } from '@/types/story'

export type AtmosphereKind = 'mist' | 'fireflies' | 'rain-sun' | 'confetti' | 'petals' | 'sparkles'

export interface StoryAtmosphere {
  kind: AtmosphereKind
  label: string
  tint: string
}

export interface PageHotspot {
  word: string
  gloss: string
  x: number
  y: number
}

export type MiniBeatInteraction = 'tap' | 'wipe'

export interface PageMiniBeat {
  storyId: string
  pageIndex: number
  kind: MiniBeatInteraction
  icon: string
  promptEn: string
  promptZh: string
  doneEn: string
  doneZh: string
  accent: string
  targetSteps: number
}

const STORY_ATMOSPHERES: Record<string, StoryAtmosphere> = {
  'flag-in-the-fog': { kind: 'mist', label: 'Morning Mist', tint: '#e4f1ee' },
  'spot-the-cub': { kind: 'sparkles', label: 'Forest Dapples', tint: '#f7d56a' },
  'a-lot-of-dots': { kind: 'petals', label: 'Paint Dots', tint: '#e8795f' },
  'the-big-tug': { kind: 'sparkles', label: 'Sunny Dust', tint: '#f5be58' },
  'one-hundred-steps': { kind: 'fireflies', label: 'Hilltop Breeze', tint: '#f9d46b' },
  'mia-can-cook': { kind: 'sparkles', label: 'Warm Steam', tint: '#f6a77e' },
  'camp-by-the-pond': { kind: 'fireflies', label: 'Pond Fireflies', tint: '#ffe374' },
  'shop-by-the-ship': { kind: 'rain-sun', label: 'Sea Spray', tint: '#8dd6de' },
  'band-on-the-bench': { kind: 'confetti', label: 'Music Notes', tint: '#f28b6b' },
  'cake-by-the-lake': { kind: 'confetti', label: 'Party Sparkles', tint: '#f598b3' },
  'tune-at-home': { kind: 'sparkles', label: 'Melody Glow', tint: '#f5c75c' },
  'prince-on-stage': { kind: 'confetti', label: 'Stage Lights', tint: '#b59ce6' },
  'sunset-picnic': { kind: 'petals', label: 'Sunset Petals', tint: '#f59d6e' },
  'sunny-bridge-fair': { kind: 'petals', label: 'Fair Bubbles', tint: '#84d3cb' },
  'stars-at-the-farm': { kind: 'fireflies', label: 'Farm Stars', tint: '#ffe066' },
  'rain-train-to-the-beach': { kind: 'rain-sun', label: 'Rain & Sunbeams', tint: '#7ec8e3' },
  'moonlight-pie-camp': { kind: 'fireflies', label: 'Moonlight Glow', tint: '#ffe792' },
  'crown-at-the-fair': { kind: 'petals', label: 'Golden Leaves', tint: '#f4b956' },
  'castle-on-the-cliff': { kind: 'mist', label: 'Cliff Breeze', tint: '#d7e6f0' },
  'star-island-parade': { kind: 'confetti', label: 'Parade Confetti', tint: '#f2785c' },
  'secret-of-the-lighthouse': { kind: 'sparkles', label: 'Lighthouse Beam', tint: '#ffe37a' },
  'the-clockwork-owl': { kind: 'sparkles', label: 'Brass Sparks', tint: '#f2b857' },
  'echo-in-the-crystal-cave': { kind: 'fireflies', label: 'Crystal Shimmer', tint: '#84e0e8' },
  'the-midnight-bakery-race': { kind: 'sparkles', label: 'Sugar Dust', tint: '#ffd699' },
  'snow-fox-express': { kind: 'mist', label: 'Snow Flurries', tint: '#e6f4fc' },
  'garden-of-giant-pumpkins': { kind: 'petals', label: 'Autumn Leaves', tint: '#f29a4b' },
  'coral-reef-postal-boat': { kind: 'rain-sun', label: 'Reef Bubbles', tint: '#79d4e0' },
  'paper-plane-olympics': { kind: 'confetti', label: 'Hilltop Gusts', tint: '#92d5f5' },
  'shadow-puppet-theater': { kind: 'fireflies', label: 'Candlelight Glow', tint: '#ffcf6e' },
  'sky-map-over-star-island': { kind: 'sparkles', label: 'Sky Horizon Glow', tint: '#ffd966' },
}

export function getStoryAtmosphere(storyId: string): StoryAtmosphere {
  return STORY_ATMOSPHERES[storyId] ?? { kind: 'sparkles', label: 'Story Glow', tint: '#f7cb59' }
}

/** Deterministic string hash for reproducible safe-zone hotspot positions across all 478 pages. */
function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Pre-balanced safe-zone anchor templates keeping pins along lower/side prop areas away from character faces. */
const HOTSPOT_SLOTS: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  [
    [22, 70],
    [76, 66],
    [48, 72],
  ],
  [
    [24, 64],
    [78, 56],
    [52, 70],
  ],
  [
    [20, 58],
    [76, 68],
    [44, 68],
  ],
  [
    [28, 70],
    [74, 60],
    [54, 72],
  ],
]

/** Generate non-overlapping illustrated picture hotspots for a page's learnItems (max 3). */
export function getPageHotspots(
  storyId: string,
  pageIndex: number,
  learnItems: readonly LearnItem[] | undefined,
): PageHotspot[] {
  if (!learnItems || learnItems.length === 0) return []
  const items = learnItems.slice(0, 3)
  const templateIndex = hashSeed(`${storyId}:p${pageIndex}`) % HOTSPOT_SLOTS.length
  const template = HOTSPOT_SLOTS[templateIndex]!

  return items.map((item, idx) => {
    const base = template[idx % template.length]!
    const jitter = hashSeed(`${storyId}:${pageIndex}:${item.word.toLowerCase()}`)
    const dx = ((jitter & 15) - 7) * 0.75
    const dy = (((jitter >> 4) & 15) - 7) * 0.65
    const x = Math.round(Math.min(82, Math.max(18, base[0] + dx)) * 10) / 10
    const y = Math.round(Math.min(72, Math.max(22, base[1] + dy)) * 10) / 10
    return {
      word: item.word,
      gloss: item.gloss ?? '',
      x,
      y,
    }
  })
}

/** Curated interactive turning-point mini-beats across all 20 stories (non-blocking & playful). */
export const STORY_MINI_BEATS: readonly PageMiniBeat[] = [
  {
    storyId: 'flag-in-the-fog',
    pageIndex: 12,
    kind: 'wipe',
    icon: '🌫️',
    promptEn: 'Wipe the fog to spot the red flag!',
    promptZh: '擦开浓雾，找到小红旗！',
    doneEn: 'The fog cleared! Red flag found!',
    doneZh: '浓雾散开啦，找到小红旗！',
    accent: '#e2684b',
    targetSteps: 3,
  },
  {
    storyId: 'spot-the-cub',
    pageIndex: 12,
    kind: 'tap',
    icon: '🌿',
    promptEn: 'Tap the leaves to spot the cub!',
    promptZh: '点点树叶，找到小豹子！',
    doneEn: 'Peek-a-boo! The cub smiled!',
    doneZh: '躲猫猫成功！小豹子笑啦！',
    accent: '#df9822',
    targetSteps: 3,
  },
  {
    storyId: 'a-lot-of-dots',
    pageIndex: 14,
    kind: 'tap',
    icon: '🎨',
    promptEn: 'Tap 3 colorful dots onto the canvas!',
    promptZh: '点 3 下，画上彩色小圆点！',
    doneEn: 'Pop! Colorful dot masterpiece!',
    doneZh: '哇！彩色点点画完成啦！',
    accent: '#e2684b',
    targetSteps: 3,
  },
  {
    storyId: 'the-big-tug',
    pageIndex: 14,
    kind: 'tap',
    icon: '🪢',
    promptEn: 'Tap fast to help tug the rope!',
    promptZh: '快点点绳子，一起拔河！',
    doneEn: 'Heave-ho! Great teamwork!',
    doneZh: '嘿哟嘿哟！齐心协力真棒！',
    accent: '#df9822',
    targetSteps: 3,
  },
  {
    storyId: 'one-hundred-steps',
    pageIndex: 16,
    kind: 'tap',
    icon: '🪜',
    promptEn: 'Tap to climb the last hilltop steps!',
    promptZh: '点一点，登上最后几级台阶！',
    doneEn: 'Top of the hill! Nan waves hello!',
    doneZh: '登上山顶啦！外婆在招手！',
    accent: '#59a69d',
    targetSteps: 3,
  },
  {
    storyId: 'mia-can-cook',
    pageIndex: 15,
    kind: 'wipe',
    icon: '🍓',
    promptEn: 'Stir the berry jam pot!',
    promptZh: '搅一搅，煮出香甜红莓果酱！',
    doneEn: 'Yum! Sweet shiny berry jam!',
    doneZh: '好香呀！亮晶晶的果酱煮好啦！',
    accent: '#d45a79',
    targetSteps: 3,
  },
  {
    storyId: 'camp-by-the-pond',
    pageIndex: 14,
    kind: 'tap',
    icon: '🏮',
    promptEn: 'Tap to light the pond camp lantern!',
    promptZh: '点亮池塘边的露营灯！',
    doneEn: 'Warm golden light by the pond!',
    doneZh: '暖暖的露营灯亮起来啦！',
    accent: '#f0b63e',
    targetSteps: 3,
  },
  {
    storyId: 'shop-by-the-ship',
    pageIndex: 14,
    kind: 'tap',
    icon: '⛵',
    promptEn: 'Tap to raise the white sail!',
    promptZh: '点一点，升起小船的白帆！',
    doneEn: 'Whoosh! Ready to sail the bay!',
    doneZh: '呼啦！扬帆起航啦！',
    accent: '#4a98ba',
    targetSteps: 3,
  },
  {
    storyId: 'band-on-the-bench',
    pageIndex: 16,
    kind: 'tap',
    icon: '🥁',
    promptEn: 'Tap 3 beats on the band drum!',
    promptZh: '敲 3 下小鼓，奏响乐队节奏！',
    doneEn: 'Boom-tat-boom! Everyone cheers!',
    doneZh: '咚哒咚！大家一起鼓掌！',
    accent: '#e2684b',
    targetSteps: 3,
  },
  {
    storyId: 'cake-by-the-lake',
    pageIndex: 16,
    kind: 'tap',
    icon: '🎂',
    promptEn: 'Tap to light the birthday candle!',
    promptZh: '点亮湖畔生日蛋糕的小蜡烛！',
    doneEn: 'Happy wishes by the lake!',
    doneZh: '蜡烛亮啦！祝愿实现！',
    accent: '#e47ba4',
    targetSteps: 3,
  },
  {
    storyId: 'tune-at-home',
    pageIndex: 16,
    kind: 'tap',
    icon: '🎵',
    promptEn: 'Tap to play 3 golden notes!',
    promptZh: '点出 3 个金色音符！',
    doneEn: 'What a sweet home melody!',
    doneZh: '家里响起美妙的旋律！',
    accent: '#df9822',
    targetSteps: 3,
  },
  {
    storyId: 'prince-on-stage',
    pageIndex: 14,
    kind: 'wipe',
    icon: '🎭',
    promptEn: 'Sweep open the velvet stage curtain!',
    promptZh: '滑开舞台幕布，好戏开场！',
    doneEn: 'Bravo! Spotlight on the prince!',
    doneZh: '太棒啦！灯光照亮小王子！',
    accent: '#8f6ec4',
    targetSteps: 3,
  },
  {
    storyId: 'sunset-picnic',
    pageIndex: 14,
    kind: 'tap',
    icon: '🌬️',
    promptEn: 'Tap to spin the sunset windmill!',
    promptZh: '点一点，让日落风车转起来！',
    doneEn: 'Whoosh! Golden sunset breeze!',
    doneZh: '呼呼转起来！金色的日落微风！',
    accent: '#e67f4c',
    targetSteps: 3,
  },
  {
    storyId: 'sunny-bridge-fair',
    pageIndex: 15,
    kind: 'tap',
    icon: '🫧',
    promptEn: 'Tap to float sunny fair bubbles!',
    promptZh: '点一点，吹出彩虹泡泡！',
    doneEn: 'Pop-pop! Shimmering bubbles!',
    doneZh: '啵啵啵！亮晶晶的大泡泡！',
    accent: '#59a69d',
    targetSteps: 3,
  },
  {
    storyId: 'stars-at-the-farm',
    pageIndex: 16,
    kind: 'tap',
    icon: '⭐',
    promptEn: 'Tap to twinkle the farm stars!',
    promptZh: '点亮农场夜空的小星星！',
    doneEn: 'Twinkle! The whole barn glows!',
    doneZh: '一闪一闪，谷仓闪闪发光！',
    accent: '#e8b339',
    targetSteps: 3,
  },
  {
    storyId: 'rain-train-to-the-beach',
    pageIndex: 14,
    kind: 'wipe',
    icon: '🌧️',
    promptEn: 'Wipe the raindrops off the train window!',
    promptZh: '擦干火车车窗上的小雨滴！',
    doneEn: 'Sunshine ahead! Look, the beach!',
    doneZh: '阳光出来啦！看见大海滩了！',
    accent: '#4a98ba',
    targetSteps: 3,
  },
  {
    storyId: 'moonlight-pie-camp',
    pageIndex: 15,
    kind: 'tap',
    icon: '🥧',
    promptEn: 'Tap to warm the moonlight berry pie!',
    promptZh: '点一点，端出暖暖的月光果派！',
    doneEn: 'Moonlight feast ready to share!',
    doneZh: '月光野餐派准备好啦！',
    accent: '#d99838',
    targetSteps: 3,
  },
  {
    storyId: 'crown-at-the-fair',
    pageIndex: 15,
    kind: 'wipe',
    icon: '👑',
    promptEn: 'Polish the harvest crown till it shines!',
    promptZh: '擦亮丰收小皇冠，让它闪闪发光！',
    doneEn: 'Sparkling golden harvest crown!',
    doneZh: '哇！丰收皇冠亮晶晶！',
    accent: '#e0a22d',
    targetSteps: 3,
  },
  {
    storyId: 'castle-on-the-cliff',
    pageIndex: 14,
    kind: 'wipe',
    icon: '🐑',
    promptEn: 'Comb the little lamb’s fluffy wool!',
    promptZh: '轻轻梳理小羊软绵绵的羊毛！',
    doneEn: 'Fluffy, cozy, and super happy!',
    doneZh: '小羊蓬松又开心！',
    accent: '#59a69d',
    targetSteps: 3,
  },
  {
    storyId: 'star-island-parade',
    pageIndex: 16,
    kind: 'wipe',
    icon: '🌈',
    promptEn: 'Brush rainbow paint on the parade arch!',
    promptZh: '刷上彩虹颜料，装扮游行拱门！',
    doneEn: 'Rainbow parade ready! Hooray!',
    doneZh: '彩虹拱门闪亮登场！耶！',
    accent: '#e2684b',
    targetSteps: 3,
  },
]

const MINI_BEAT_LOOKUP = new Map<string, PageMiniBeat>(
  STORY_MINI_BEATS.map((beat) => [`${beat.storyId}:${beat.pageIndex}`, beat]),
)

export function getPageMiniBeat(storyId: string, pageIndex: number): PageMiniBeat | null {
  return MINI_BEAT_LOOKUP.get(`${storyId}:${pageIndex}`) ?? null
}
