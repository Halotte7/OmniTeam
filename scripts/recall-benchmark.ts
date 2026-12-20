// Synthetic retrieval diagnostics, never sent to a model. Keep expected results
// independent of the ranking implementation. A related glossary entry or
// background note can be useful without answering the question by itself.
import assert from 'node:assert/strict'
import { notesFor, type Project, type ProjectNote } from '../src/shared'
import { maxRecall, recallMemory, recalledIds } from '../src/core/retrieval'

const terms = {
  pv: 'PV = 光伏',
  pump: '地源热泵（GSHP）',
  bim: 'BIM = 建筑信息模型',
  toc: '目录（TOC）',
  card: '通行证 = 门禁卡',
  pv2: '光伏 = 太阳能电池',
}
const facts = {
  tariff: '光伏上网电价为每千瓦时 0.42 元，使用未舍入的原始读数。',
  roof: '光伏方阵位于三号楼南侧屋顶，朝向正南。',
  clean: '光伏组件每季度清洗一次。',
  coil: '地源热泵的地埋管设计深度 90 米。',
  winter: '地源热泵只在冬季供暖，夏季切换空气源机组。',
  noise: '空气源机组的噪声检测安排在北侧围墙。',
  rate: '电表倍率为 40，旧台账的 50 已经作废。',
  peak: '最高用电负荷出现在周四下午三点。',
  battery: '储能电池的标称容量是 480 kWh。',
  rain: '雨水收集池容积为 14 立方米。',
  fee: '停车费按小时计收，参会者享受半价。',
  gate: '车库入口临时移至东门。',
  deposit: '门禁卡押金由前台原路退回。',
  loss: '门禁卡挂失需要到行政楼二层办理。',
  room: '阅览区东厅开放 24 席，西厅开放 11 席。地下层关闭。',
  lunch: '午餐在食堂二层，过敏原见菜单。',
  coffee: '茶歇在南厅入口处，提供咖啡和果汁。',
  time: '研讨会于周三上午九时开始，线上直播延迟十分钟。',
  class: '培训教室在行政楼二层西侧。',
  invoice: '电子发票必须在次月五号前申领。',
  feedback: '匿名问卷在闭幕式之后开放一周。',
  badge: '胸牌应标注姓名和分组颜色，不印手机号。',
  bus: '夜间班车末班为 22 点，沿海河路行驶。',
  garden: '屋顶花园只在午后开放。',
  poster: '宣传海报沿用深蓝底和白色字样。',
  opening: '开幕式主持人应在八点到达会场。',
  report: '年报摘要使用简体中文，正文采用双栏排版。',
  appendix: '附录中的图表按章节重新编号。',
  contents: '目录页不标页码，一级标题要加粗。',
  drawings: '建筑信息模型按楼栋拆分为独立的 IFC 文件。',
  archive: '图纸归档保留 DWG 原件。',
  equation: '温度修正公式保留三位小数，最终读数保留一位。',
  client: 'HTTP client retries use exponential backoff.',
  payment: 'Payment webhook events require a unique delivery ID.',
  browser: 'Browser sessions expire after 45 minutes of inactivity.',
  battery2: 'The inverter trips above 60 degrees Celsius.',
  logo: 'Use a monochrome vector logo on dark backgrounds.',
  voice: 'Narration should be recorded at 48 kHz in a quiet room.',
  store: 'SQLite exports must preserve Unicode and line breaks.',
  deploy: 'Production releases go out on Tuesdays with two reviewers.',
  backup: 'Keep a local backup of the project database for 30 days.',
  noise2: 'The pressure sensors run at 2 Hz during calibration.',
  legend: 'Map legend labels use a 12 point font.',
  image: 'Cover illustrations use a 16:9 aspect ratio.',
  desk: 'Reception is staffed until 18:00 on weekdays.',
  font: '正文与注释使用同一字体。',
}
// Each row is [goal, required facts, acceptable related context, optional filenames].
// An empty required set means that nothing is expected beyond the standing context.
const queries: [string, string, string?, string[]?][] = [
  ['PV 上网电价按什么口径结算？', 'tariff', 'pv roof clean pv2'],
  ['哪座楼顶有光伏方阵？', 'roof', 'pv pv2 clean tariff'],
  ['光伏组件的清洗周期', 'clean', 'pv pv2 roof tariff'],
  ['GSHP 的地埋管有多深？', 'coil', 'pump winter'],
  ['冬季由哪台机组供暖？', 'winter', 'pump coil noise'],
  ['空气源机组在哪里测噪声？', 'noise', 'winter'],
  ['旧台账和电表倍率有出入，用哪个数？', 'rate'],
  ['用电高峰在星期几？', 'peak'],
  ['储能系统的电池容量', 'battery'],
  ['雨水收集池能存多少水？', 'rain'],
  ['研讨会期间停车费能打折吗？', 'fee', 'time gate'],
  ['车库临时从哪里进？', 'gate', 'fee'],
  ['通行证押金怎么退？', 'deposit', 'card loss'],
  ['门禁卡丢失后如何挂失？', 'loss', 'card deposit'],
  ['阅览区一共开放多少席？', 'room'],
  ['午餐安排在几层？', 'lunch'],
  ['茶歇提供什么饮品？', 'coffee'],
  ['直播比研讨会晚多久？', 'time'],
  ['培训教室在哪？', 'class'],
  ['电子发票哪天截止申领？', 'invoice'],
  ['会后匿名问卷开放多久？', 'feedback'],
  ['胸牌能印手机号吗？', 'badge'],
  ['晚上最后一趟班车几点？', 'bus'],
  ['屋顶花园何时开放？', 'garden'],
  ['宣传海报的配色', 'poster'],
  ['主持人几点到达会场？', 'opening'],
  ['年报正文用几栏？', 'report', 'font'],
  ['附录图表编号规则', 'appendix'],
  ['TOC 的页码怎么处理？', 'contents', 'toc'],
  ['BIM 要按楼栋拆分吗？', 'drawings', 'bim'],
  ['图纸需要保留什么原件？', 'archive'],
  ['温度修正的读数保留几位小数？', 'equation'],
  ['How often does the HTTP client retry?', 'client'],
  ['What identifies a payment webhook event?', 'payment'],
  ['When does a browser session expire?', 'browser'],
  ['Inverter temperature limit', 'battery2'],
  ['Logo for a dark theme', 'logo'],
  ['Narration sample rate', 'voice'],
  ['Preserve Unicode in SQLite exports', 'store'],
  ['Which days can we deploy to production?', 'deploy'],
  ['How long do we keep database backups?', 'backup', 'store'],
  ['Pressure sensor sampling frequency', 'noise2'],
  ['Minimum map legend font size', 'legend'],
  ['Cover illustration dimensions', 'image'],
  ['Reception hours on weekdays', 'desk'],
  ['修正文档的注释字体', 'font'],
  ['检查错误重试次数', 'client', '', ['src/HTTPClient.ts']],
  ['检查图片比例', 'image', '', ['docs/cover.png']],
  ['核对轮询时长', 'browser', '', ['src/browserSession.ts']],
  ['完成核验', 'tariff roof clean', 'pv pv2', ['分析/PV读数.csv']],
  ['整理园区交通费用和末班车时间', 'fee bus', 'gate'],
  ['列出午餐和茶歇的位置', 'lunch coffee'],
  ['给出屋顶花园和光伏方阵的位置', 'roof garden', 'pv pv2 tariff clean'],
  ['排练合唱节目', ''],
  ['谁负责失物招领？', ''],
  ['HX', ''],
  ['Convert the recipe to metric units', ''],
  ['新员工年度体检', ''],
  ['运动会报名表', ''],
  ['预算还剩多少钱？', ''],
]
// The second project exercises numbered locations and multi-word aliases.
const warehouseTerms = {
  kit: 'QCM = Quality Control Manual',
  zt: '自提柜（locker）',
  cm: 'CM = cold room',
  box: '包装箱 = 周转箱',
  na: 'NA = North Annex',
  ms: 'MSDS = 材料安全数据表',
}
const warehouseFacts = {
  guide: 'Quality Control Manual is maintained by the inspection office.',
  contract: 'Billing uses the invoice associated with a purchase order.',
  audit: 'Incoming quality records are archived for two years.',
  queue: 'Service desk locker reservations expire at 21:00.',
  key: '自提柜密码失效时请到接待处领取新凭条。',
  temp: 'The cold room must be kept at five degrees.',
  repair: 'All cold packs are returned to the supplier for disposal.',
  seats: 'Conference room capacity is 80 attendees.',
  route: 'Cold room deliveries enter through the north gate.',
  stock: '周转箱每批入库十八只，外借最多三只。',
  belt: '传送带的包装速度每分钟三十件。',
  name: 'North Annex is the default receiving address for returns.',
  west: 'West Annex holds two printers and one scanner.',
  msds: '材料安全数据表由供货商随首批物料交付。',
  safe: '安全帽和反光背心在值班室领取。',
  east: '1号舱入场须登记，可经东侧通道进入。',
  west2: '2号舱入场需先提交预约，通道在车库旁。',
  log: '3号舱入场记录在每周末备份。',
  exit: '紧急出口全天保持畅通。',
  alarm: '备用电源的低压告警延时为三秒。',
  alarm2: '请为冷库告警保留工单编号。',
  safety: '食品样品送检必须采用带封条的隔热箱。',
  rule: '食品样品应先拍照再开封。',
  sample: '样品照片按生产日期排序。',
  user: '活动照片在获得同意后才可公开。',
  expiry: '订单在付款后两个工作日内发货。',
  cheque: '对公付款须附发票和合同。',
  refund: '退款只可退回原支付账户。',
  device: '扫码枪使用可充电电池。',
  manual: '条码打印机的手册放在三号抽屉。',
  drivers: 'The barcode printer requires the vendor driver.',
  delivery: 'Use JSON for shipment notifications.',
  label: 'Pallet labels use high contrast black text.',
  api: 'The receipt endpoint requires a delivery token.',
  issue: 'Record damage claims in a shared spreadsheet.',
  cam: 'Camera images are stored in separate date folders.',
  weight: 'Weight is measured in grams before packaging.',
  inspection: 'Saturday collection is only available before noon.',
  cust: 'Customer contact details appear on the shipping notice.',
  cm2: 'Room bookings stop at 4 p.m.',
}
const warehouseQueries: [string, string, string?, string[]?][] = [
  ['Who maintains the QCM?', 'guide', 'kit'],
  ['Quality control manual owner', 'guide', 'kit'],
  ['Update the quality training checklist', 'audit', 'kit guide'],
  ['When do locker reservations expire?', 'queue', 'zt key'],
  ['自提柜密码失效了怎么办', 'key', 'zt queue'],
  ['Target temperature for CM', 'temp', 'cm route'],
  ['How are the cold packs disposed of?', 'repair'],
  ['How many attendees fit in a conference room?', 'seats'],
  ['Cold room deliveries and routing', 'route', 'cm temp'],
  ['包装箱能外借几只？', 'stock', 'box'],
  ['传送带包装速度', 'belt'],
  ['Return address for NA', 'name', 'na'],
  ['Where can I find printers and a scanner?', 'west', 'drivers'],
  ['MSDS 谁来提供？', 'msds', 'ms'],
  ['反光背心在哪领？', 'safe'],
  ['2号舱入场要求', 'west2'],
  ['备份3号舱记录', 'log'],
  ['1号舱入场登记', 'east'],
  ['紧急出口开放时间', 'exit'],
  ['电源低压告警延多久？', 'alarm'],
  ['冷库的工单要保留什么？', 'alarm2'],
  ['食品样品怎么装箱送检？', 'safety', 'rule'],
  ['样品能不能在拍照前开封？', 'rule', 'sample safety'],
  ['活动的照片给谁看？', 'user'],
  ['订单付款几天后发货？', 'expiry'],
  ['对公付款需要哪两个文件？', 'cheque'],
  ['退款能换别的账户吗？', 'refund'],
  ['扫码枪要准备什么电池？', 'device'],
  ['打印机手册放哪儿？', 'manual'],
  ['Which driver supports the barcode printer?', 'drivers'],
  ['通知格式', 'delivery', '', ['src/ShipmentNotifications.ts']],
  ['Pallet label color', 'label'],
  ['How to call the receipt endpoint', 'api'],
  ['Storage for damage claims', 'issue'],
  ['Camera image layout', 'cam'],
  ['Weight unit before packaging', 'weight'],
  ['Do you offer Saturday collection?', 'inspection'],
  ['What should a shipping notice include?', 'cust'],
  ['解释样品送检和退款流程', 'safety refund', 'rule sample'],
  ['New supplier bank fees', ''],
  ['钢结构屋顶防水设计', ''],
  ['What does a new starter do?', ''],
  ['准备午餐过敏原公示', ''],
  ['Archive system compatibility', ''],
  ['财务部门加班打车', ''],
  ['怎么连接无线网络', ''],
]
// Final, separate editorial cases. These queries were written after the ranker was frozen.
const mediaTerms = {
  dv: 'DCP = Digital Cinema Package',
  cm: '字幕文件 = captions',
  proxy: '低清代理（proxy）',
}
const mediaFacts = {
  delivery: 'Digital Cinema Package is delivered on encrypted storage.',
  upload: 'The upload folder accepts only TIFF images.',
  subs: '字幕文件保存为 UTF-8 编码，扩展名为 srt。',
  export: 'Captions use at most two lines per screen.',
  proxies: '低清代理保留七天，源视频长期保存。',
  raw: 'Do not delete original camera footage before final sign-off.',
  grading: '调色建议以导演确认的参考图为准。',
  audio: '采访声音响度统一为 -16 LUFS。',
  mix: '音乐响度听感要低于同期声。',
  background: '旁白在安静的录音棚内录制。',
  time: 'Trailer length must be less than 90 seconds.',
  cover: '专辑封面采用方形，边长三千像素。',
  photo: '宣传照保留摄影师署名。',
  cut1: '第 1 版片头使用过渡字幕。',
  cut2: '第 2 版片头删去过渡字幕，保留片名。',
  hall1: '1 号厅装有激光投影仪。',
  hall2: '2 号厅需要自带转接线。',
  venue: 'The premiere venue has a wheelchair ramp on the south side.',
  expiry: 'Release forms are retained for two years.',
  locale: '片名译文由发行团队核定。',
  soundtrack: '背景音乐只使用已获得授权的曲目。',
  outbound: '向媒体发送空镜头前须有书面批准。',
}
const mediaQueries: [string, string, string?, string[]?][] = [
  ['How do we deliver the DCP?', 'delivery', 'dv'],
  ['Which format does the upload folder accept?', 'upload'],
  ['字幕文件的扩展名', 'subs', 'cm export'],
  ['How many lines of captions can appear?', 'export', 'cm subs'],
  ['proxy 保存期限', 'proxies', 'proxy'],
  ['When can original camera footage be removed?', 'raw'],
  ['调色参考图由谁确认', 'grading'],
  ['核查采访响度', 'audio', 'mix'],
  ['背景音乐是否需要授权', 'soundtrack', 'mix'],
  ['旁白在哪里录制？', 'background'],
  ['Maximum trailer duration', 'time'],
  ['封面像素尺寸', 'cover'],
  ['宣传照是否署名', 'photo'],
  ['比较第1版和第2版片头', 'cut1 cut2'],
  ['第 2 版片头内容', 'cut2'],
  ['1号厅使用哪种投影仪', 'hall1'],
  ['2号厅需要带什么？', 'hall2'],
  ['Where is the wheelchair ramp?', 'venue'],
  ['Retention period for release forms', 'expiry'],
  ['片名怎么确定译文？', 'locale', 'cut2'],
  ['发空镜头给媒体需要什么手续？', 'outbound'],
  ['交付字幕文件和专辑封面', 'subs cover', 'cm export'],
  ['How many seconds can the preview run?', 'time'],
  ['每张电影票的销售价格', ''],
  ['停车位够不够用', ''],
  ['Holiday shipping deadline', ''],
]
function run(
  name: string,
  terms: Record<string, string>,
  facts: Record<string, string>,
  queries: [string, string, string?, string[]?][],
) {
  const notes: ProjectNote[] = Object.entries({ ...terms, ...facts }).map(([id, text], i) => ({
    id,
    text,
    kind: id in terms ? 'term' : 'fact',
    archived: false,
    updated: i + 1,
  }))
  notes.push(
    { id: 'always', kind: 'rule', archived: false, updated: 70, text: '仅使用已核实的公开资料。' },
    {
      id: 'internal',
      kind: 'fact',
      manual: true,
      archived: false,
      updated: 71,
      text: '光伏电价、停车费、门禁卡押金和票据信息仅供内审。',
    },
    {
      id: 'withdrawn',
      kind: 'decision',
      archived: true,
      updated: 72,
      text: '地源热泵、光伏、会议室和 API 沿用去年的安排。',
    },
    { id: 'hidden-alias', kind: 'term', manual: true, archived: false, updated: 73, text: 'HX = 光伏' },
  )
  assert.ok(notes.length <= 60)
  const project: Project = {
    id: 'synthetic',
    name: '园区开放日',
    root: 'unused',
    memory: '内部检索样例',
    notes,
  }
  let right = 0,
    wanted = 0,
    top = 0,
    positives = 0,
    extra = 0,
    total = 0,
    cleanEmpty = 0,
    complete = 0
  const words = (value = '') => value.split(' ').filter(Boolean)
  for (const [goal, answer, context, selected] of queries) {
    const expected = words(answer),
      allowed = words(context)
    for (const id of [...expected, ...allowed])
      assert.ok(
        notes.some((n) => n.id === id),
        id,
      )
    const ids = notesFor(project, { goal, selected, useMemory: true, smartMemory: true }).map(
      (n) => n.id,
    )
    assert.deepEqual(
      ids,
      recallMemory(project, { goal, selected })
        .filter((h) => h.selected)
        .map((h) => h.id),
    )
    assert.deepEqual(ids.slice(0, 2), ['brief', 'always'])
    const hits = ids.slice(2)
    assert.ok(hits.length <= maxRecall)
    assert.ok(hits.every((id) => !['internal', 'withdrawn', 'hidden-alias'].includes(id)))
    const missed = expected.filter((id) => !hits.includes(id)),
      wrong = hits.filter((id) => !expected.includes(id) && !allowed.includes(id))
    if (expected.length) {
      positives++
      if (expected.includes(hits[0])) top++
    } else if (!hits.length) cleanEmpty++
    if (!missed.length && !wrong.length) complete++
    if (
      (missed.length || wrong.length || (expected.length && !expected.includes(hits[0]))) &&
      process.argv.includes('--details')
    )
      console.log({ goal, hits, missed, wrong })
    total += hits.length
    right += expected.length - missed.length
    wanted += expected.length
    extra += wrong.length
  }
  console.log({
    name,
    notes: notes.length,
    queries: queries.length,
    requiredFactsFound: right,
    requiredFacts: wanted,
    topFact: top,
    positiveQueries: positives,
    cleanEmpty,
    emptyQueries: queries.length - positives,
    unrelated: extra,
    optionalSelections: total,
    fullyMatched: complete,
  })
}
run('campus', terms, facts, queries)
run('warehouse', warehouseTerms, warehouseFacts, warehouseQueries)

run('media', mediaTerms, mediaFacts, mediaQueries)

// Timings are observations, not pass/fail thresholds. Cold runs use fresh
// note objects. Warm runs vary the goal while the project remains open.
if (process.argv.includes('--timings')) {
  for (const chars of [80, 400, 2000]) {
    const notes: ProjectNote[] = Array.from({ length: 60 }, (_, i) => ({
      id: String(i),
      kind: i === 0 ? 'term' : i % 7 ? 'fact' : 'decision',
      updated: i,
      archived: false,
      text:
        i === 0
          ? 'PV = 光伏'
          : Array.from(
              { length: Math.ceil(chars / 24) + 1 },
              (_, j) =>
                (i % 10 === 0 ? '南面光伏电源' : '西院活动室') +
                '储能控制器 ' +
                i +
                '-' +
                j +
                '，年度检修周期以' +
                (2020 + j) +
                '年报为准。',
            )
              .join('')
              .slice(0, chars),
    }))
    const p = { id: 'memory-timings', name: '采暖季', root: 'unused', memory: '采暖季测试', notes }
    const times = { cold: [] as number[], picker: [] as number[], counter: [] as number[] }
    for (let i = 0; i < 28; i++) {
      const spec = { goal: '核对 PV 控制器维修安排 ' + i, selected: ['solarPanel.csv'] }
      const fresh = structuredClone(p)
      const start = performance.now()
      const initial = recallMemory(fresh, spec)
      const a = performance.now()
      const visible = recallMemory(p, spec)
      const b = performance.now()
      const ids = recalledIds(p, spec)
      const c = performance.now()
      assert.deepEqual(visible, initial)
      assert.deepEqual(
        ids,
        visible.filter((h) => h.selected).map((h) => h.id),
      )
      if (i >= 3) {
        times.cold.push(a - start)
        times.picker.push(b - a)
        times.counter.push(c - b)
      }
    }
    for (const [path, values] of Object.entries(times)) {
      values.sort((a, b) => a - b)
      console.log(
        JSON.stringify({
          chars,
          notes: notes.length,
          path,
          p50ms: +values[12].toFixed(2),
          p95ms: +values[23].toFixed(2),
          samples: values.length,
        }),
      )
    }
  }
}
