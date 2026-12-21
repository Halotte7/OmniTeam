import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Answer } from '../src/ui/answer'

const read = (text: string) => renderToStaticMarkup(createElement(Answer, { text }))
test('delivered text stays inert and fenced code is never interpreted as markup', () => {
  const text =
    '# 结论\r\n**核对**与 `report.txt`\r\n<img src=x>\n![img](https://example.org)\n[link](javascript:alert(1))\n```js\n<strong>**x**</strong>\n```'
  const html = read(text)
  assert.match(html, /<h3>结论<\/h3>/)
  assert.match(html, /<strong>核对<\/strong>/)
  assert.match(html, /<code>report.txt<\/code>/)
  assert.ok(html.includes('&lt;strong&gt;**x**&lt;/strong&gt;'))
  assert.doesNotMatch(html, /<(img|script|a|iframe|style|object)\b/)
  assert.ok(html.includes('![img](https://example.org)'))
})
test('reader preserves nonsequential list numbers, table values and incomplete or ambiguous syntax', () => {
  const html = read(
    '3. 三\n8. 八\n- 结论\n\n|设备|读数|\n|:---|---:|\n|电表|1.80|\n缺少列\n\n```txt\n# 未完成',
  )
  assert.match(html, /<li value="3">三<\/li><li value="8">八/)
  assert.match(html, /<ul><li>结论/)
  assert.match(html, /<th scope="col">设备/)
  assert.match(html, /<td>1.80<\/td>/)
  assert.ok(html.includes('缺少列'))
  assert.ok(html.includes('```txt\n# 未完成'))
  assert.doesNotMatch(read('A\\|B\n---|---\nC|D'), /<table>/)
  assert.match(read('56'), /concise/)
  assert.ok(read('*'.repeat(9000)).includes('*'.repeat(9000)))
})
