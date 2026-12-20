import type { RequestSpec, Change } from '../shared'

type Rule = { path: string; max?: number }
type TextRequest = Pick<RequestSpec, 'goal' | 'allowFiles' | 'folder' | 'dialogueRounds'>

// Deliberately narrow. Only infer a whole-file check for a single explicit
// plain-text target. Other goals are assessed by the reviewer as before.
export function textRule({ goal, allowFiles, folder, dialogueRounds }: TextRequest): Rule | undefined {
  if (!allowFiles || folder || dialogueRounds == null) return
  const targets = [
    ...goal.matchAll(
      /(?:^|[。；，,;！!？?\n])\s*(?:请\s*)?(?:只|仅)(?:交付|生成|输出|提交)\s*(?:一[个份](?:纯文本|文本)?文件\s*)?[\x60“"]?([\p{L}\p{N}][\p{L}\p{N}_-]{0,99}\.txt)[\x60”"]?(?=\s*(?:[。；，,;！!？?\n]|$))/giu,
    ),
  ]
  if (targets.length !== 1 || goal.match(/\.txt/gi)?.length !== 1) return
  if (
    /(?:不要|不用|无需|禁止|不必)(?:生成|写入|交付|输出|提交)|只读|(?:再次|再|还|另)(?:生成|交付|输出|提交)/u.test(
      goal,
    )
  )
    return
  return { path: targets[0][1], max: characterLimit(goal) }
}

function characterLimit(goal: string) {
  if (
    /(?:每[段行条句页]|标题|摘要|正文|引言|不含|除外|不计|字节|汉字|中文字符|不限制|取消限制)/u.test(
      goal,
    )
  )
    return
  const limits = [...goal.matchAll(/(?:不超过|最多|至多)\s*([1-9]\d{0,4})\s*个?\s*字(?:符)?/gu)]
  if (limits.length !== 1 || Number(limits[0][1]) > 80000) return
  const { index, 0: phrase } = limits[0]
  if (!/(?:一[份篇封则条]|全文|总字数|整份文件|总计|^)\s*$/u.test(goal.slice(0, index))) return
  if (!/^\s*(?:的|[。；，,;！!？?\n]|$)/u.test(goal.slice(index! + phrase.length))) return
  return Number(limits[0][1])
}

export function ruleLabel(rule: Rule) {
  if (!rule.max) return '本机核验 · 仅交付 ' + rule.path + '，内容不能为空'
  return '本机核验 · ' + rule.path + ' 最多 ' + rule.max + ' 个非空白字符（含标点）'
}

export function checkDelivery(spec: TextRequest, files: Pick<Change, 'path' | 'content'>[]) {
  const rule = textRule(spec)
  if (!rule) return
  const file = files.find((f) => f.path === rule.path)
  const count = file ? Array.from(file.content.replace(/\s/gu, '')).length : 0
  const over = !!rule.max && count > rule.max
  const problem =
    !file || !count
      ? '缺少有效内容'
      : over
        ? '当前 ' + count + ' 个，请精简并保留必要信息'
        : files.length > 1
          ? '还有额外文件，请移除'
          : ''
  if (problem)
    return {
      approved: false as const,
      feedback: ruleLabel(rule) + '。' + problem + '。只交付 ' + rule.path + '。',
      mustChange: !count || over ? [rule.path] : [],
    }
}
