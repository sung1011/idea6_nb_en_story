# idea6_nb_en_story / 星词岛故事库

story-first English learning stories for Star Words App

Vue 3 绘本阅读器，完整收录 **Season 1（Stories 1–6）× Season 2（Stories 7–20）× Season 3（Stories 21–30）共 30 册互动双语绘本**（衔接 UFLI Foundations × Cambridge Pre A1 Starters → A1 Movers 双轨课标，涵盖 718 页暖色水粉手绘插画与 442 个去重核心词）。

线上地址（启用 GitHub Pages 后）：

https://sung1011.github.io/idea6_nb_en_story/

- First story: [Flag in the Fog / 雾里的旗](stories/flag-in-the-fog.md)（22 pages）
- Second story: [Spot the Cub / 找小豹](stories/spot-the-cub.md)（23 pages）
- Third story: [A Lot of Dots! / 点点大乱画](stories/a-lot-of-dots.md)（24 pages）
- Fourth story: [The Big Tug! / 沙漠大拔河](stories/the-big-tug.md)（25 pages）
- Fifth story: [One Hundred Steps! / 一百级台阶！](stories/one-hundred-steps.md)（24 pages）
- Sixth story: [Mia Can Cook! / Mia 会做饭了！](stories/mia-can-cook.md)（24 pages）
- Seventh story (S2): [Camp by the Pond! / 池塘边露营！](stories/camp-by-the-pond.md)（24 pages）
- Eighth story (S2): [Shop by the Ship! / 大船边的小店！](stories/shop-by-the-ship.md)（24 pages）
- Ninth story (S2): [Band on the Bench! / 长椅小乐队！](stories/band-on-the-bench.md)（24 pages）
- Tenth story (S2): [Cake by the Lake! / 湖畔生日蛋糕！](stories/cake-by-the-lake.md)（24 pages）
- Eleventh story (S2): [Tune at Home! / 家里的音乐会！](stories/tune-at-home.md)（24 pages）
- Twelfth story (S2): [Prince on Stage! / 舞台上的小王子！](stories/prince-on-stage.md)（24 pages）
- Thirteenth story (S2): [Sunset Picnic! / 日落风车野餐！](stories/sunset-picnic.md)（24 pages）
- Fourteenth story (S2): [Sunny Bridge Fair! / 晴天小桥园游会！](stories/sunny-bridge-fair.md)（24 pages）
- Fifteenth story (S2): [Stars at the Farm! / 农场星空夜！](stories/stars-at-the-farm.md)（24 pages）
- Sixteenth story (S2): [Rain Train to the Beach! / 雨天海滩小火车！](stories/rain-train-to-the-beach.md)（24 pages）
- Seventeenth story (S2): [Moonlight Pie Camp! / 月光果派营地！](stories/moonlight-pie-camp.md)（24 pages）
- Eighteenth story (S2): [Crown at the Fair! / 丰收节的小皇冠！](stories/crown-at-the-fair.md)（24 pages）
- Nineteenth story (S2): [Castle on the Cliff! / 悬崖上的小城堡！](stories/castle-on-the-cliff.md)（24 pages）
- Twentieth story (S2 Finale): [Star Island Parade! / 星词岛大巡游！](stories/star-island-parade.md)（24 pages）
- Twenty-first story (S3 Mystery): [Secret of the Lighthouse! / 灯塔的秘密！](stories/secret-of-the-lighthouse.md)（24 pages）
- Twenty-second story (S3 Invention): [The Clockwork Owl! / 发条猫头鹰！](stories/the-clockwork-owl.md)（24 pages）
- Twenty-third story (S3 Explore): [Echo in the Crystal Cave! / 水晶洞里的回声！](stories/echo-in-the-crystal-cave.md)（24 pages）
- Twenty-fourth story (S3 Cooking): [The Midnight Bakery Race! / 午夜烘焙大赛！](stories/the-midnight-bakery-race.md)（24 pages）
- Twenty-fifth story (S3 Winter): [Snow Fox Express! / 雪狐特快列车！](stories/snow-fox-express.md)（24 pages）
- Twenty-sixth story (S3 Science): [Garden of Giant Pumpkins! / 巨型南瓜园！](stories/garden-of-giant-pumpkins.md)（24 pages）
- Twenty-seventh story (S3 Ocean): [Coral Reef Postal Boat! / 珊瑚礁邮递船！](stories/coral-reef-postal-boat.md)（24 pages）
- Twenty-eighth story (S3 Sports): [Paper Plane Olympics! / 纸飞机运动会！](stories/paper-plane-olympics.md)（24 pages）
- Twenty-ninth story (S3 Theater): [Shadow Puppet Theater! / 皮影小剧场！](stories/shadow-puppet-theater.md)（24 pages）
- Thirtieth story (S3 Finale): [Sky Map Over Star Island! / 热气球俯瞰星词岛！](stories/sky-map-over-star-island.md)（24 pages）
- Character sheets: [角色设定](docs/characters.md)（Mia / Ben / Rat；Cub / Bug / Mom Leopard；Pup / Figgy / Cat；Cap / Nan；Frog / Crab / Chick；Mom & Dad；Cat & Market；Red Tip / Nurse Lily / Lamb；Captain Pip / Milo / Echo / Chef Olive / Tundra / Bramble / Otto / Coach Jay / Shadow）

## 本地开发

在 `app/` 目录安装并启动：

```bash
cd app
npm install
npm run dev
```

构建与质量检查（代码规范、单元测试、覆盖率、构建）：

```bash
cd app
npm install
npm run lint
npm run test:coverage
npm run build
```

把 `stories/*.md` 解析成阅读器 JSON（`dev` / `build` 也会自动跑）：

```bash
cd app
npm run parse-stories
```

页级英文朗读与逐词时间轴（`audio/<story-id>/pNN-en.mp3` 与 `timings.json`）已全量升级为 **Orpheus-3B（`tara`）自然人声 + Whisper 词级对齐**，通过 Google Colab Notebook [colab_orpheus_tts.ipynb](app/scripts/colab_orpheus_tts.ipynb) 调用 [genOrpheusAudio.py](app/scripts/genOrpheusAudio.py) 批量生成（32k MP3）。

442 个单词闪卡（`games/wormhole-orchard/audio/<word>.mp3`）与 718 条重点短语（`audio/phrases/<slug>.mp3`）亦已全量升级为 **Orpheus-3B（`tara`）自然人声**（与绘本正文音色完全一致，`-16 LUFS` 响度统一、32k 24kHz 单声道 MP3），通过独立 Colab 任务 [colab_orpheus_words_phrases.ipynb](app/scripts/colab_orpheus_words_phrases.ipynb) 与脚本 [genOrpheusWordPhraseAudio.py](app/scripts/genOrpheusWordPhraseAudio.py) 批量生成（支持同音词安全 Whisper 质检与 Drive 自动断点续跑）。

若需临时回退 Edge Neural TTS 补齐重点短语或中文页级/短语/词义配音（`audio/<story-id>/pNN-zh.mp3`、`audio/zh-clips/<hash>.mp3`，`zh-CN-XiaoxiaoNeural`），可用以下命令：

```bash
cd app
python3 -m pip install edge-tts
npm run gen-phrase-tts -- --prune
npm run gen-zh-tts -- --prune
```

## 内容与结构

| 路径 | 作用 |
|------|------|
| `stories/flag-in-the-fog.md` | 故事源稿（勿改写正文） |
| `stories/spot-the-cub.md` | 第二本故事源稿（勿改写正文） |
| `stories/a-lot-of-dots.md` | 第三本故事源稿（勿改写正文） |
| `stories/phrases.json` | 全 30 册 718 页重点短语真源（原文连续片段 + 中文释义） |
| `docs/characters.md` | 角色一致性规则、角色表与画图提示前缀 |
| `docs/characters/` | Mia / Ben / Rat / Cub / Bug / Mom Leopard 角色参考图 |
| `docs/story-schema.md` | 页字段说明（en / zh / pattern / phrase / image / audioEn 等） |
| `app/scripts/parseStory.mjs` | Markdown + `stories/phrases.json` → 阅读器 JSON |
| `app/scripts/mediaManifest.mjs` | 给 `images/`、`audio/`、`games/` 与 `models/` 算内容哈希，构建时输出外置 `assets/media-manifest-<hash>.json` 并预加载 |
| `app/scripts/blender/render_island_map.py` | Blender 4.0 Cycles 脚本：渲染 2.5D 星词岛主岛地图底图（S1–S2 白昼/日落）并投影 20 个地标坐标 |
| `app/scripts/blender/render_island_s3.py` | Blender 4.0 Cycles 脚本：渲染 2.5D 星海秘境岛地图底图（S3 白昼/日落）并投影 10 个地标坐标 |
| `app/scripts/blender/build_trophies.py` | Blender 4.0 脚本：生成全 29 座专属 3D 故事奖杯（`.glb`）与棚拍缩略图 |
| `app/scripts/genOrpheusAudio.py` | Orpheus-3B 自然英文朗读与 Whisper 逐词时间轴生成管线（配套 `colab_orpheus_tts.ipynb`） |
| `app/scripts/genOrpheusWordPhraseAudio.py` | Orpheus-3B 442 单词 + 718 短语音色统一批量生成脚本（配套 `colab_orpheus_words_phrases.ipynb`） |
| `app/scripts/genPhraseTts.py` | 按故事 JSON 生成重点短语神经英文音频 `audio/phrases/*.mp3` |
| `app/scripts/genZhTts.py` | 按故事 JSON 生成全部中文页级/词义/短语神经音频 `pNN-zh.mp3` 与 `audio/zh-clips/*.mp3` |
| `app/public/stories/flag-in-the-fog.json` | Flag in the Fog 阅读器 JSON |
| `app/public/stories/spot-the-cub.json` | Spot the Cub 阅读器 JSON |
| `app/public/stories/a-lot-of-dots.json` | A Lot of Dots! 阅读器 JSON |
| `app/public/images/island/` | 双岛暖色水粉地图（S1–S2 星词岛 + S3 星海秘境岛，白昼/日落）与地标坐标 `landmarks.json` / `landmarks-s3.json` |
| `app/public/images/trophies/` | 29 座 3D 故事奖杯缩略图与 `catalog.json` |
| `app/public/models/trophies/` | 29 座按需懒加载的 3D 奖杯 `.glb` 模型（Three.js 360° 观赏） |
| `app/public/images/flag-in-the-fog/` | 各页水粉手绘插图（`p01.webp` … `p22.webp`） |
| `app/public/images/spot-the-cub/` | Spot the Cub 插图（`p01.webp` … `p23.webp`） |
| `app/public/images/a-lot-of-dots/` | A Lot of Dots! 插图（`p01.webp` … `p24.webp`）与词图 |
| `app/public/audio/flag-in-the-fog/` | 预生成页级英文朗读（`p01-en.mp3` …）和 `timings.json` |
| `app/public/audio/spot-the-cub/` | Spot the Cub 页级英文朗读和 `timings.json` |
| `app/public/audio/a-lot-of-dots/` | A Lot of Dots! 页级英文朗读（`p01-en.mp3` … `p24-en.mp3`） |
| `app/public/versions.json` | 版本记录（最新在前）；每次有意义的发布追加一条 |
| `app/public/games/index.json` | Games 目录：虫洞果园、词卡小园、虫洞探照灯、星星弹弓、小篮子接词、海底寻宝潜艇、拼词工坊 |
| `app/src/components/gameWinBanner.vue` | 七款游戏共用的局末庆祝条：叠在仍可见的场景上，Play again / Back to Games |
| `app/src/components/wormholeSpotlight.vue` | 虫洞探照灯：听目标词，在可拖动圆形灯光里点 3 张词图之一 |
| `app/src/components/starSlingshot.vue` | 星星弹弓：听目标词，拖动或点按瞄准，把星星弹进对应词图气泡 |
| `app/src/components/wordRainBasket.vue` | 小篮子接词：听目标词，左右滑动篮子接住飘下来的词图 |
| `app/src/components/subTreasureClaw.vue` | 海底寻宝潜艇：听目标词，点一下放下摆动的爪子，抓住海底对应的词图宝贝 |
| `app/assets/icon-master.png` | 旧版应用图标母版备份（1024，不进 public） |
| `app/scripts/makePwaIcons.py` | 从母版生成 `pwa512` / `pwa192` / `appleTouchIcon` / `favicon.png` |
| `app/public/pwa192.png` / `pwa512.png` | PWA 安装图标（Mia 暖色水粉手绘风） |
| `app/public/appleTouchIcon.png` | iOS 添加到主屏幕图标 |
| `app/public/favicon.png` | 站点 favicon（48×48 PNG） |
| `app/` | Vue 3 + Vite + TypeScript 阅读器（`vite-plugin-pwa`） |
| `.github/workflows/deployPages.yml` | 推送到 `main` 后执行 doctor、lint、单测、构建、Playwright smoke 测试并发布 GitHub Pages |

## 阅读器（Stage 6）

- 始终中英对照：英文标题后紧跟较小的浅色中文标题（可换行）；正文只显示英文（固定两行高度），**CN** 是句首约 32px 高的胶囊按钮（气泡图标 + CN，浅底深描边，按下略缩小；无中文时隐藏），点开弹层并朗读，不触发英文朗读；换行齐左、无悬挂缩进
- 换故事：左上角故事书架展示全部 30 册绘本水粉手绘封皮、序号、在读/已读完角标与阅读进度条。切换故事会保留各本故事独立的阅读页码，随时切回续读
- 续读：刷新或重开应用后夹紧在 1..N 页，打开直接回到**当前故事**上次页（无提示条）；Home 键回到第 1 页
- 插图：各页绑定 `images/<story-id>/pNN.webp`（全 30 册均已接入）；缺图时回退 16:9 奶油色绘本风 SVG 占位。画稿上不叠关键词或页码。画稿需压缩后再入库。各册故事的释义气泡和总结页词卡在有词图时显示手绘小图
- 朗读：打开一页后自动先读英文、停约 0.5 秒再用中文朗读译文。Settings → **General** 的 **Auto read** 默认开。**Read Chinese** 也默认开；关掉后自动朗读只读英文，不读中文。点 **CN**、词卡中文和短语中文不受影响。点英文句子只读英文；**CN** 弹出译文并朗读中文。整页英文朗读（点句子、自动朗读、再点重播）用语速 **Voice speed**（50%–100%，步进 10，默认 100%），作用在 Orpheus mp3 的 `playbackRate` 和缺文件时的系统英文声；词卡、短语和中文仍是正常语速。有英文 mp3 和 `timings.json` 时，任意语速都按时间轴给当前词加一层很淡的底色（约 120ms 淡入；不改字号、字重或对比；翻页/停止/读完会清掉）。缺 `audioEn` 走系统英文声时不跟读。`prefers-reduced-motion` 时底色仍在，只去掉过渡。手动点读或翻页会立刻停掉自动队列。浏览器拦截自动播放时，等第一次点击后再读当前页
- 点词：句中加粗焦点词只作标记（可保留复数等表面形式），点击句子任意处（含加粗词）播放整句英文；点辅词芯片弹出释义气泡（词图 + 自然拼读音素块 + 中文短义，词卡上无 **CN**，释义占出空位）。词卡一律用原形：句子高亮 `pens` 时，卡片写 `pen`、神经语音 mp3 读 `pen`、图用 `pen.webp`。打开词卡或再点英文词：优先播放神经英文词音，约 300ms 后再读中文释义。关卡、换卡、翻页或开始整页朗读会立刻停掉这串。页级译文弹层仍保留 **CN**。每页一条短语芯片（英文 + 较小浅色中文），点按先用神经英文声读短语并同步高亮正文对应短语区间，约 300ms 后再读中文释义；整段播放期间芯片保持按下态。新的点按、翻页或其他朗读会立刻停掉这串朗读和自动朗读。短语芯片尽量单行显示
- 翻页：支持插画/正文左右横滑翻页与大触摸热区的 Prev / Next（iPad 等宽屏横置视口自动切换左右双页对开绘本布局）。点一下仍翻一页；按住 Prev 约 0.5 秒跳到第 1 页（与 Home / Read again 相同），按住 Next 约 0.5 秒跳到最后一页正文（与 End 相同，不进 Summary）。总结页按住 Prev 也回第 1 页；按钮禁用时不响应长按。整页英文朗读（Orpheus mp3，或缺 `audioEn` 时的系统英文声，含跟读）期间 Prev / Next 变淡并禁用（不隐藏、不改布局），长按跳页、方向键 / Home / End 与滑动均不翻页；词卡、短语等短朗读不锁。读完、出错、停止或回退读完立刻解锁，最长 20 秒自动解锁。首页 / Summary 的原有 Prev、Next 规则不变。最后一页再点 Next 进入本课总结（页码仍为 Summary，进度停在最后一页）。总结页 **Words** 网格为去重关键词（首次出现顺序），点卡片打开与阅读器相同的释义气泡；**Patterns** 展示本课核心句式；**Phrases · 重点短语** 列出去重短语（首次出现顺序），可点朗读。**Read again** 回到第 1 页，Prev 回到最后一页
- 阅读卡标题行右侧 **Settings** 齿轮：齿轮上方有淡淡的 `Cached N/M pages`（按页计；该页图、英 mp3、时间轴和词音词图都齐才算一页）。`General` 顶部有 **Add to Home Screen** 卡片（已是独立窗口或安装完成后隐藏；从不自动弹窗）。`General` 里还有 **Auto read**、**Read Chinese**（默认开；关掉后自动朗读跳过中文）、**Sound effects**（音效开关）和 **Voice speed**（50%–100%，步进 10，默认 100%；只作用于整页英文朗读）。下一页未缓存完时 Next 略微变暗，仍可点。`Version` 显示已安装版本，并始终列出最近 10 个按版本号合并的更新（同号多条摘要合成一行）；可 **Check for updates**（立刻拉取 `versions.json`，无新版本 toast **You're up to date.**，有则 **Update available**）和 **Clear cache**（toast **Cache cleared.** 约 2 秒后注销 Service Worker、清空 Cache Storage 并硬刷新，不碰 localStorage）。Settings 内没有 **Update**。`GM` 可 **Reset all data**（清空本应用全部 localStorage 后重载）
- 更新弹层：每 10 秒带 cache-bust 拉取 `versions.json`，若有比已安装版本号更新的组，齿轮关闭时在设置外弹出这些版本行，顶部一个 **Update**（写入已确认版本、清缓存、保留进度、硬刷新）。已是最新则不显示弹层
- PWA：可安装到主屏幕（`standalone`）；预缓存阅读器壳 + 故事 JSON，游戏组件与 Three.js 按路由异步分包。页级英文 mp3、插图 webp 和 `timings.json` 走运行时 Cache First，不进预缓存。地址带内容哈希 `?v=`，文件改了就会拉新资源，不必清缓存。翻页时后台预取后两页的图和英文 mp3；故事打开后在空闲时低并发把本章资源写入缓存（省流量模式跳过），并启用最近 3 本绘本 LRU 缓存自动淘汰策略，防止全 30 册媒体触发 iOS Safari 容量上限。`versions.json` 用 Network First，以免挡住更新检测
- 互动故事（Interactive Storybook）：外挂式互动剧本图层（`app/public/stories/interactions/<story-id>.json`，现已覆盖 Season 1–3 **全 30/30 本绘本**，书架全部点亮 `✨ Interactive` 徽章），在不改动正文 Markdown 与 100% 复用现有 `16:9` 插图/手绘词卡的前提下支持四大内嵌互动：① **画面热点寻宝**（点触插画物象触发微光气泡与神经词音）、② **道具入画解谜**（拖拽或点选词卡币进入画面虚线光圈帮主角过关）、③ **关键情节点剧情问答与殊途同归微选择**、④ **高潮页节拍连点与自然拼读魔法锁**。阅读页顶部与 Settings → **General** 提供 **Interactive / Read only** 一键切换，URL 带 `?author=1` 开启点击画面自动复制 `(x, y)` 百分比坐标工具
- Games：阅读器进入当前故事的游戏列表（带 URL History 栈、通关三星徽章统计、家长成长报告、**全岛错词复习**与**脱图进阶模式**，错词与查词自动加权优先抽查）。已开放 **Worm Hole Orchard / 虫洞果园**（Season 1）、**Word Match Garden / 词卡小园**、**Wormhole Spotlight / 虫洞探照灯**、**Star Slingshot / 星星弹弓**、**Word Rain Basket / 小篮子接词**、**Submarine Treasure / 海底寻宝潜艇** 以及第 7 款拼读编码游戏 **Phonics Tile Builder / 拼词工坊**（6 款词卡类游戏已全部支持 Stories 1–30 全 30 册与全岛复习）。七款游戏答对时从画面中心爆开暖金、珊瑚和薄荷色小星星与纸屑，金色光环扩开淡出，弹性表扬胶囊弹出随机英文短句并响轻柔双音提示，整局结束后场景保留并叠庆祝条。

进度按本故事写入 `localStorage`（并支持成长报告内 `SWI1:` 跨设备备份与恢复码）。每次有意义的发布请在 `app/public/versions.json` 顶部追加 `{ id, version, date, summary }`（新条目用英文）。当前版本 **0.6.173**。

## 安装到主屏幕（PWA）

站点已是 HTTPS（GitHub Pages），带 Web App Manifest（`name` 为 Star Word Island，`short_name` 为 Star Words）、192/512 PNG 图标和服务 Worker，满足可安装条件。安装后以独立窗口打开，入口为 `/idea6_nb_en_story/`。浏览器里不自动弹出安装提示；入口只在 Settings → **General** 的 **Add to Home Screen**。

**Chrome / Edge（电脑）**

1. 打开 https://sung1011.github.io/idea6_nb_en_story/
2. 地址栏右侧点安装图标，或菜单 → **Install Star Word Island** / **将此应用安装到电脑**
3. 确认安装。之后可从应用列表或桌面快捷方式打开，不再显示浏览器工具栏

**Chrome / Edge（Android）**

1. 用 Chrome 或 Edge 打开上面的地址
2. 菜单 → **安装应用** 或 **添加到主屏幕**
3. 主屏幕会出现 Star Words 图标

**Safari（iPhone / iPad）**

1. 必须用 **Safari** 打开（不要用 Chrome / 微信内置浏览器）
2. 点底部分享按钮（方框加箭头）
3. 滑到 **添加到主屏幕**，名称用 Star Word Island
4. 点添加。主屏幕图标打开后是无 Safari 地址栏的独立窗口

若没有安装入口：确认打开的是 HTTPS 线上地址（不是 `localhost`），并等页面加载完成以便注册 Service Worker。

## 启用 GitHub Pages

仓库 Settings 里打开 Pages，并选 GitHub Actions 作为发布源：

1. 打开 https://github.com/sung1011/idea6_nb_en_story/settings/pages
2. **Source** 选 **GitHub Actions**（不要选 “Deploy from a branch”）
3. 推送到 `main` 后会跑 `Deploy GitHub Pages` workflow：在 `app/` 执行 `npm ci` + `doctor` + `lint` + `test` + `build` + `smoke`，通过后把 `app/dist` 发布出去
4. Vite `base` 已设为 `/idea6_nb_en_story/`，对应项目主页
5. 首次启用后打开：https://sung1011.github.io/idea6_nb_en_story/

如果 Actions 里 deploy job 报 Pages 环境未授权，回到上面第 2 步确认 Source 已是 GitHub Actions。
