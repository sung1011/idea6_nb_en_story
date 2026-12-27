// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ReaderNavBar from '@/components/readerNavBar.vue'
import ReaderSentencePanel from '@/components/readerSentencePanel.vue'
import StoryReader from '@/components/storyReader.vue'
import { useAutoReadSetting } from '@/composables/useAutoRead'
import type { Story, StoryPage } from '@/types/story'
import { findPhraseSegmentRange, parseEnSegments } from '@/utils/parseEn'

const PAGE_1: StoryPage = {
  id: 'p01',
  index: 1,
  en: 'A red **flag** is in the **fog**.',
  zh: '一面红旗在雾里。',
  pattern: 'A ___ is in the ___.',
  focusWord: 'flag',
  focusNote: '',
  focusRaw: '',
  knowledge: '',
  gloss: '',
  highlights: ['flag', 'fog'],
  learnItems: [
    { word: 'flag', gloss: '旗帜', image: null },
    { word: 'fog', gloss: '雾', image: null },
  ],
  image: null,
  audioEn: null,
  audioZh: null,
  phrase: 'in the fog',
  phraseZh: '在雾里',
}

const PAGE_2: StoryPage = {
  id: 'p02',
  index: 2,
  en: 'Run up the **hill**!',
  zh: '跑上山坡！',
  pattern: 'Run up the ___.',
  focusWord: 'hill',
  focusNote: '',
  focusRaw: '',
  knowledge: '',
  gloss: '',
  highlights: ['hill'],
  learnItems: [{ word: 'hill', gloss: '小山', image: null }],
  image: null,
  audioEn: null,
  audioZh: null,
  phrase: 'up the hill',
  phraseZh: '上山坡',
}

const MOCK_STORY: Story = {
  id: 'flag-in-the-fog',
  title: 'Flag in the Fog',
  titleZh: '雾中的旗帜',
  version: '1.0',
  label: 'S1 · Story 1',
  scene: 'Hill',
  structure: 'Simple',
  notes: '',
  source: '',
  pageCount: 2,
  pages: [PAGE_1, PAGE_2],
}

describe('ReaderSentencePanel component', () => {
  it('renders karaoke follow highlight, phrase span highlight, and emits gloss/phrase interactions', async () => {
    const segments = parseEnSegments(PAGE_1.en, PAGE_1.learnItems.map((i) => i.word))
    const phraseRange = findPhraseSegmentRange(segments, PAGE_1.phrase)
    expect(phraseRange).not.toBeNull()

    const wrapper = mount(ReaderSentencePanel, {
      props: {
        storyId: MOCK_STORY.id,
        page: PAGE_1,
        showChinese: true,
        openZh: false,
        playingLang: 'en',
        playingPhrase: PAGE_1.phrase,
        enSegments: segments,
        followIndex: 2, // "flag"
        activePhraseRange: phraseRange,
        learnItems: PAGE_1.learnItems,
        isOpenWord: (w) => w === 'flag',
      },
      global: {
        stubs: {
          EchoRecorder: { template: '<div class="echo-stub" />' },
        },
      },
    })

    // Karaoke follow word highlight
    const followSpans = wrapper.findAll('.line-text .word.follow')
    expect(followSpans).toHaveLength(1)
    expect(followSpans[0]?.text()).toBe('flag')

    // Phrase span highlight ("in the fog")
    const phraseSpans = wrapper.findAll('.line-text .phrase-hl')
    expect(phraseSpans.map((s) => s.element.textContent).join('').trim()).toBe('in the fog')
    expect(wrapper.find('.line-text .phrase-hl-start').exists()).toBe(true)
    expect(wrapper.find('.line-text .phrase-hl-end').exists()).toBe(true)

    // Clicking phrase chip & word chip emits expected events
    await wrapper.find('.chip.phrase').trigger('click')
    expect(wrapper.emitted('playPhrase')?.[0]?.[0]).toEqual(PAGE_1)

    const wordChips = wrapper.findAll('.chip.word')
    expect(wordChips).toHaveLength(2)
    expect(wordChips[0]?.classes()).toContain('open')
    await wordChips[1]?.trigger('click')
    expect(wrapper.emitted('openGloss')?.[0]?.[0]).toBe('fog')

    await wrapper.find('.cn-inline').trigger('click')
    expect(wrapper.emitted('toggleZh')).toBeTruthy()
  })
})

describe('ReaderNavBar component', () => {
  it('displays page progress and summary state and emits navigation clicks', async () => {
    const wrapper = mount(ReaderNavBar, {
      props: {
        onSummary: false,
        pageIndex: 1,
        pageCount: 2,
        prevEnabled: false,
        nextEnabled: true,
        nextPageLoading: false,
        questDone: true,
      },
    })

    expect(wrapper.find('.count').text()).toBe('1 / 2')
    expect((wrapper.find('button.prev').element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.find('button.next').classes()).toContain('quest-done')

    await wrapper.find('button.next').trigger('click')
    expect(wrapper.emitted('navClick')?.[0]?.[1]).toBe('next')

    await wrapper.setProps({ onSummary: true, prevEnabled: true, nextEnabled: false })
    expect(wrapper.find('.count').text()).toBe('★ Summary')
  })
})

describe('StoryReader integration', () => {
  beforeEach(() => {
    localStorage.clear()
    useAutoReadSetting().setEnabled(false)
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 404 }))
  })

  it('turns pages forward to Summary, back to page 2, and opens word gloss popover', async () => {
    const wrapper = mount(StoryReader, {
      props: {
        story: MOCK_STORY,
        stories: [
          {
            id: MOCK_STORY.id,
            title: MOCK_STORY.title,
            titleZh: MOCK_STORY.titleZh,
            label: MOCK_STORY.label,
            pageCount: 2,
          },
        ],
      },
      global: {
        stubs: {
          AppSettings: { template: '<div class="settings-stub" />' },
          EchoRecorder: { template: '<div class="echo-stub" />' },
          PagePlaceholder: { template: '<div class="art-stub" />' },
          StorySummary: { template: '<div class="summary-stub">Summary View</div>' },
        },
      },
    })

    await nextTick()
    expect(wrapper.find('.count').text()).toBe('1 / 2')
    expect(wrapper.find('.line-text').text()).toContain('flag')

    // Click a learn word chip -> opens GlossPanel (teleported to body)
    await wrapper.findAll('.chip.word')[0]!.trigger('click')
    await nextTick()
    expect(document.body.querySelector('[data-gloss-panel]')).not.toBeNull()

    // Turn page 1 -> page 2
    await wrapper.find('button.next').trigger('click')
    await nextTick()
    expect(wrapper.find('.count').text()).toBe('2 / 2')
    expect(wrapper.find('.line-text').text()).toContain('hill')

    // Turn page 2 -> Summary
    await wrapper.find('button.next').trigger('click')
    await nextTick()
    expect(wrapper.find('.summary-stub').exists()).toBe(true)
    expect(wrapper.find('.count').text()).toBe('★ Summary')

    // Turn Prev from Summary -> back to page 2
    await wrapper.find('button.prev').trigger('click')
    await nextTick()
    expect(wrapper.find('.count').text()).toBe('2 / 2')

    wrapper.unmount()
  })
})
