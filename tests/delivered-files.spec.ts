import { expect, test } from 'vitest'
import { fileCategory, groupFiles, isDeliveredFiles } from '../src/delivered-files.ts'

test.each([
  ['/out/方案.docx', 'word'], ['C:\\out\\预算.XLSX', 'excel'],
  ['data.csv', 'excel'], ['deck.pptx', 'slides'], ['report.PDF', 'pdf'],
  ['image.png', 'image'], ['clip.mp4', 'media'], ['archive.zip', 'other'],
  ['docs.xlsx/README', 'other'], ['docx', 'other'],
])('classifies the actual filename %s as %s', (path, category) => {
  expect(fileCategory(path)).toBe(category)
})

test('rejects unavailable and malformed history instead of presenting an empty success', () => {
  expect(isDeliveredFiles(undefined)).toBe(false)
  expect(isDeliveredFiles({ files: [{ path: '/out/a.docx' }], truncated: false })).toBe(false)
  expect(isDeliveredFiles({ files: [{ path: '/out/a\u0000.docx', updatedAt: 1 }], truncated: false })).toBe(false)
  expect(isDeliveredFiles({ files: [], truncated: false })).toBe(true)
})

test('keeps the same display order for mixed platforms and equal timestamps', () => {
  const files = ['\\\\share\\报表.XLSX', 'C:\\文档\\方案.docx', '/out/预算.csv', '/folder.xlsx/file', '/out/计划.docx']
    .map(path => ({ path, updatedAt: 1 }))
  const groups = groupFiles(files, 'all')
  expect(groups).toEqual([
    { kind: 'word', rows: [files[1], files[4]] },
    { kind: 'excel', rows: [files[0], files[2]] },
    { kind: 'other', rows: [files[3]] },
  ])
  expect(groupFiles(files, 'excel')).toEqual([groups[1]])
  expect(groupFiles(files, 'search')).toEqual([])
  expect(groupFiles(files, 'plans')).toEqual([])
})
