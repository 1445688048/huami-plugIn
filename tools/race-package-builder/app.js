const state = {
  fileName: '',
  gpx: null,
  imageFile: null,
  imageName: '',
  packageJson: null,
  customElevationProfile: null,
  startTimeSource: 'empty',
  aiPlanById: new Map(),
}

const APP_VERSION = '2026-04-30-cloud-ai-v1'

const ELEVATION_PROFILES = {
  raw: { label: '原始 GPX', smoothingRadiusPoints: 0, deadbandM: 0 },
  plan: { label: '计划图接近', smoothingRadiusPoints: 5, deadbandM: 6 },
  official: { label: '官方近似', smoothingRadiusPoints: 3, deadbandM: 6 },
  zepp: { label: 'Zepp 近似', smoothingRadiusPoints: 5, deadbandM: 10 },
  strong: { label: '强过滤', smoothingRadiusPoints: 10, deadbandM: 12 },
}

const els = {
  appVersion: document.querySelector('#appVersion'),
  gpxFile: document.querySelector('#gpxFile'),
  planImage: document.querySelector('#planImage'),
  sampleEvery: document.querySelector('#sampleEvery'),
  elevationProfile: document.querySelector('#elevationProfile'),
  targetGain: document.querySelector('#targetGain'),
  matchGain: document.querySelector('#matchGain'),
  startTime: document.querySelector('#startTime'),
  startTimeSource: document.querySelector('#startTimeSource'),
  raceName: document.querySelector('#raceName'),
  shortName: document.querySelector('#shortName'),
  raceId: document.querySelector('#raceId'),
  routeSummary: document.querySelector('#routeSummary'),
  parseStatus: document.querySelector('#parseStatus'),
  imagePreview: document.querySelector('#imagePreview'),
  imageEmpty: document.querySelector('#imageEmpty'),
  runOcr: document.querySelector('#runOcr'),
  ocrStatus: document.querySelector('#ocrStatus'),
  ocrRaw: document.querySelector('#ocrRaw'),
  aiPlanInput: document.querySelector('#aiPlanInput'),
  applyAiPlan: document.querySelector('#applyAiPlan'),
  copyAiPrompt: document.querySelector('#copyAiPrompt'),
  geminiApiKey: document.querySelector('#geminiApiKey'),
  geminiModel: document.querySelector('#geminiModel'),
  runCloudAi: document.querySelector('#runCloudAi'),
  aiPlanStatus: document.querySelector('#aiPlanStatus'),
  stationRows: document.querySelector('#stationRows'),
  addStation: document.querySelector('#addStation'),
  loadJiufengPlan: document.querySelector('#loadJiufengPlan'),
  generateJson: document.querySelector('#generateJson'),
  downloadJson: document.querySelector('#downloadJson'),
  copyJson: document.querySelector('#copyJson'),
  jsonOutput: document.querySelector('#jsonOutput'),
}

els.appVersion.textContent = APP_VERSION

els.gpxFile.addEventListener('change', handleGpxFile)
els.planImage.addEventListener('change', handleImageFile)
els.runOcr.addEventListener('click', runPlanOcr)
els.sampleEvery.addEventListener('change', () => state.gpx && rebuildFromGpx())
els.elevationProfile.addEventListener('change', () => state.gpx && rebuildFromGpx())
els.matchGain.addEventListener('click', matchTargetGain)
els.startTime.addEventListener('input', () => {
  state.startTimeSource = 'manual'
  updateStartTimeSource()
  syncClockFields()
})
els.addStation.addEventListener('click', addEmptyStation)
els.loadJiufengPlan.addEventListener('click', loadJiufengPlan)
els.applyAiPlan.addEventListener('click', applyAiPlan)
els.copyAiPrompt.addEventListener('click', copyAiPrompt)
els.runCloudAi.addEventListener('click', runCloudAiPlan)
els.generateJson.addEventListener('click', generatePackage)
els.downloadJson.addEventListener('click', downloadJson)
els.copyJson.addEventListener('click', copyJson)

async function handleGpxFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  state.fileName = file.name
  const text = await file.text()
  state.gpx = parseGpx(text, file.name)
  rebuildFromGpx()
}

function handleImageFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  state.imageFile = file
  state.imageName = file.name
  clearPlanFields()
  els.imagePreview.src = URL.createObjectURL(file)
  els.imagePreview.style.display = 'block'
  els.imageEmpty.style.display = 'none'
  els.runOcr.disabled = false
  setOcrStatus('上传完成，点击识别计划图', '')
}

async function runPlanOcr() {
  if (!state.imageFile) return
  if (!window.Tesseract) {
    setOcrStatus('OCR 引擎未加载，请确认网络可访问 cdn.jsdelivr.net', 'error')
    return
  }

  els.runOcr.disabled = true
  clearPlanFields()
  setOcrStatus('OCR 初始化中...', 'working')

  try {
    const imageCanvas = await fileToCanvas(state.imageFile)
    const cropped = await parsePlanFromImageRegions(imageCanvas)
    if (cropped.startClockTime) {
      els.startTime.value = cropped.startClockTime
      state.startTimeSource = 'ocr'
      updateStartTimeSource()
    }
    if (cropped.rows.length && isReliablePlanRows(cropped.rows, els.stationRows.querySelectorAll('tr').length)) {
      applyOcrRows(cropped.rows)
      els.ocrRaw.textContent = cropped.rows.map((row) => {
        const elapsed = row.debug?.elapsedText || ''
        const clock = row.debug?.clockText || ''
        return `${row.id}: ${elapsed} | ${clock}`
      }).join('\n')
      syncClockFields()
      setOcrStatus(`识别完成，已按表格区域填入 ${cropped.rows.length} 个站点；请核对后生成 JSON`, 'done')
      return
    }

    const result = await Tesseract.recognize(state.imageFile, 'chi_sim+eng', {
      logger: (event) => {
        if (event.status === 'recognizing text') {
          setOcrStatus(`识别中 ${Math.round(event.progress * 100)}%`, 'working')
        } else if (event.status) {
          setOcrStatus(event.status, 'working')
        }
      },
    })

    const rawText = result.data.text || ''
    els.ocrRaw.textContent = rawText
    const startClock = cropped.startClockTime || detectStartClockFromOcr(result.data)
    if (startClock && !cropped.startClockTime) {
      els.startTime.value = startClock
      state.startTimeSource = 'ocr'
      updateStartTimeSource()
    }
    const tableRowCount = els.stationRows.querySelectorAll('tr').length
    const sequentialRows = parseSequentialPlanRows(rawText, tableRowCount)
    const rows = sequentialRows.length ? sequentialRows : (cropped.rows.length ? cropped.rows : parsePlanFromOcr(result.data))
    if (rows.length && isReliablePlanRows(rows, els.stationRows.querySelectorAll('tr').length)) {
      applyOcrRows(rows)
    } else {
      setOcrStatus('OCR 结果未通过校验，未写入表格；请发我这张图继续适配', 'error')
      return
    }
    syncClockFields()
    setOcrStatus(`识别完成，已填入 ${rows.length} 个站点；请核对后生成 JSON`, 'done')
  } catch (error) {
    console.error(error)
    setOcrStatus(`OCR 失败：${error.message || error}`, 'error')
  } finally {
    els.runOcr.disabled = false
  }
}

function parsePlanFromOcr(data) {
  const words = normalizeOcrWords(data.words || [])
  if (words.length) {
    const byRows = parseRowsFromWordBoxes(words, data)
    if (byRows.length) return byRows
  }
  return parseRowsFromText(data.text || '')
}

async function parsePlanFromImageRegions(canvas) {
  setOcrStatus('定位计划表行...', 'working')
  const detectedRows = detectOrangePlanRows(canvas)
  if (detectedRows.length < 2) return { startClockTime: '', rows: [] }

  const startRow = detectedRows[0]
  const stationRows = detectedRows.slice(1)
  const startClockText = await recognizeCrop(canvas, {
    x: 0.79,
    y: (startRow.end - 8) / canvas.height,
    w: 0.18,
    h: 0.05,
  }, '0123456789:')
  const startClockTime = firstClock(startClockText)
  const rows = []

  for (let index = 0; index < stationRows.length; index += 1) {
    const row = stationRows[index]
    const id = index === stationRows.length - 1 ? 'FINISH' : `CP${index + 1}`
    setOcrStatus(`识别 ${id} 时间...`, 'working')
    const elapsedText = await recognizeCrop(canvas, {
      x: 0.615,
      y: (row.end - 10) / canvas.height,
      w: 0.185,
      h: 0.085,
    }, '0123456789hHmM关门 ')
    const clockText = await recognizeCrop(canvas, {
      x: 0.80,
      y: (row.end - 10) / canvas.height,
      w: 0.18,
      h: 0.085,
    }, '0123456789:+关门 ')

    rows.push({
      id,
      targetElapsedText: firstDuration(elapsedText),
      cutoffElapsedText: secondDuration(elapsedText),
      targetClockTime: firstClock(clockText),
      cutoffClockTime: secondClock(clockText),
      debug: { elapsedText, clockText },
    })
  }

  return {
    startClockTime,
    rows: rows.filter((row) => row.targetElapsedText || row.targetClockTime || row.cutoffElapsedText || row.cutoffClockTime),
  }
}

function detectOrangePlanRows(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const width = canvas.width
  const height = canvas.height
  const scanWidth = Math.floor(width * 0.18)
  const yMin = Math.floor(height * 0.20)
  const yMax = Math.floor(height * 0.88)
  const data = ctx.getImageData(0, yMin, scanWidth, yMax - yMin).data
  const hits = []

  for (let y = 0; y < yMax - yMin; y += 1) {
    let count = 0
    for (let x = 0; x < scanWidth; x += 2) {
      const offset = (y * scanWidth + x) * 4
      const r = data[offset]
      const g = data[offset + 1]
      const b = data[offset + 2]
      if (r > 220 && g > 90 && g < 190 && b < 80) count += 1
    }
    if (count > 8) hits.push(y + yMin)
  }

  const clusters = []
  for (const y of hits) {
    const last = clusters[clusters.length - 1]
    if (!last || y - last.end > 4) {
      clusters.push({ start: y, end: y, count: 1 })
    } else {
      last.end = y
      last.count += 1
    }
  }

  return clusters
    .filter((cluster) => cluster.end - cluster.start >= 8)
    .map((cluster) => ({
      start: cluster.start,
      end: cluster.end,
      y: cluster.start + (cluster.end - cluster.start) * 0.55,
    }))
}

async function recognizeCrop(sourceCanvas, region, whitelist) {
  const canvas = cropCanvas(sourceCanvas, region)
  const result = await Tesseract.recognize(canvas, 'eng', {
    tessedit_char_whitelist: whitelist,
    tessedit_pageseg_mode: '6',
  })
  return normalizeOcrText(result.data.text || '')
}

function cropCanvas(sourceCanvas, region) {
  const scale = 3
  const sx = Math.max(0, Math.floor(region.x * sourceCanvas.width))
  const sy = Math.max(0, Math.floor(region.y * sourceCanvas.height))
  const sw = Math.min(sourceCanvas.width - sx, Math.ceil(region.w * sourceCanvas.width))
  const sh = Math.min(sourceCanvas.height - sy, Math.ceil(region.h * sourceCanvas.height))
  const canvas = document.createElement('canvas')
  canvas.width = sw * scale
  canvas.height = sh * scale
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas
}

function fileToCanvas(file) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      URL.revokeObjectURL(image.src)
      resolve(canvas)
    }
    image.onerror = reject
    image.src = URL.createObjectURL(file)
  })
}

function detectStartClockFromOcr(data) {
  const words = normalizeOcrWords(data.words || [])
  if (words.length) {
    const width = data.width || Math.max(...words.map((word) => word.x1))
    const startAnchor = words.find((word) => /起点|START/i.test(normalizeOcrToken(word.text)))
    if (startAnchor) {
      const rowText = words
        .filter((word) => Math.abs(word.y - startAnchor.y) < 70 && word.x > width * 0.72)
        .sort((a, b) => a.x - b.x)
        .map((word) => word.text)
        .join(' ')
      const clock = firstClock(rowText)
      if (clock) return clock
    }
  }

  const text = normalizeOcrText(data.text || '')
  const startIndex = text.search(/起点|START/i)
  if (startIndex >= 0) {
    const cpIndex = text.indexOf('CP1', startIndex)
    const chunk = text.slice(startIndex, cpIndex > startIndex ? cpIndex : startIndex + 160)
    return firstClock(chunk)
  }
  return ''
}

function normalizeOcrWords(words) {
  return words
    .map((word) => {
      const textValue = String(word.text || '').trim()
      const bbox = word.bbox || {}
      const x0 = bbox.x0 ?? word.x0
      const x1 = bbox.x1 ?? word.x1
      const y0 = bbox.y0 ?? word.y0
      const y1 = bbox.y1 ?? word.y1
      if (!textValue || [x0, x1, y0, y1].some((n) => typeof n !== 'number')) return null
      return {
        text: textValue,
        x: (x0 + x1) / 2,
        y: (y0 + y1) / 2,
        x0,
        x1,
        y0,
        y1,
      }
    })
    .filter(Boolean)
}

function parseRowsFromWordBoxes(words, data) {
  const width = data.width || Math.max(...words.map((word) => word.x1))
  const anchors = stationAnchors(words)
  const rows = []

  for (const anchor of anchors) {
    const rowWords = words
      .filter((word) => Math.abs(word.y - anchor.y) < 55 || (word.y > anchor.y - 18 && word.y < anchor.y + 86))
      .sort((a, b) => a.x - b.x)

    const columns = {
      distance: rowWords.filter((word) => word.x > width * 0.18 && word.x < width * 0.36).map((w) => w.text).join(' '),
      elevation: rowWords.filter((word) => word.x > width * 0.34 && word.x < width * 0.50).map((w) => w.text).join(' '),
      segmentTime: rowWords.filter((word) => word.x > width * 0.48 && word.x < width * 0.64).map((w) => w.text).join(' '),
      elapsed: rowWords.filter((word) => word.x > width * 0.62 && word.x < width * 0.82).map((w) => w.text).join(' '),
      clock: rowWords.filter((word) => word.x > width * 0.78).map((w) => w.text).join(' '),
    }

    rows.push({
      id: anchor.id,
      targetElapsedText: firstDuration(columns.elapsed) || firstDuration(columns.segmentTime),
      targetClockTime: firstClock(columns.clock),
      cutoffElapsedText: secondDuration(columns.elapsed),
      cutoffClockTime: secondClock(columns.clock),
      segmentDistanceKm: firstNumber(columns.distance),
      segmentElevationGainM: firstNumber(columns.elevation),
      segmentElevationLossM: secondNumber(columns.elevation),
      segmentElapsedText: firstDuration(columns.segmentTime),
      segmentPaceSecPerKm: parsePace(columns.segmentTime),
      debug: columns,
    })
  }

  return rows.filter((row) => row.id && (row.targetElapsedText || row.targetClockTime || row.cutoffElapsedText || row.cutoffClockTime))
}

function stationAnchors(words) {
  const anchors = []
  for (const word of words) {
    const textValue = normalizeOcrToken(word.text)
    const match = textValue.match(/CP\s*([1-9]\d*)/) || textValue.match(/^C[P]?([1-9]\d*)$/)
    if (match) anchors.push({ id: `CP${match[1]}`, y: word.y })
    if (/终点|終点|FINISH/i.test(textValue)) anchors.push({ id: 'FINISH', y: word.y })
  }

  const unique = []
  for (const anchor of anchors.sort((a, b) => a.y - b.y)) {
    if (!unique.some((item) => item.id === anchor.id || Math.abs(item.y - anchor.y) < 35)) unique.push(anchor)
  }
  return unique
}

function parseRowsFromText(textValue) {
  const text = normalizeOcrText(textValue)
  const stationIds = Array.from({ length: 30 }, (_, index) => `CP${index + 1}`).concat('FINISH')
  const rows = []
  for (let index = 0; index < stationIds.length; index += 1) {
    const id = stationIds[index]
    const start = text.indexOf(id)
    if (start < 0) continue
    const nextStarts = stationIds.slice(index + 1).map((next) => text.indexOf(next, start + 1)).filter((pos) => pos >= 0)
    const end = nextStarts.length ? Math.min(...nextStarts) : text.length
    const chunk = text.slice(start, end)
    rows.push({
      id,
      targetElapsedText: firstDuration(chunk),
      targetClockTime: firstClock(chunk),
      cutoffElapsedText: secondDuration(chunk),
      cutoffClockTime: secondClock(chunk),
    })
  }
  return rows
}

function parseSequentialPlanRows(textValue, tableRowCount) {
  const text = normalizePlanTextForSequence(textValue)
  const startIndex = text.search(/起点|START/i)
  const endIndex = text.search(/\s累计\s/i)
  const body = text.slice(startIndex >= 0 ? startIndex : 0, endIndex > 0 ? endIndex : text.length)
  const targetCount = Math.max(0, tableRowCount || 0)
  const startClock = firstClock(body) || firstClock(text)
  const cutoffPattern = /(\d{1,2}\s*h\s*(?:\d{1,2}\s*m)?)\s*关\s*门\s+[^\d]{0,12}(\d{1,2}\s*[:：]\s*\d{2}\s*(?:[-+]*\s*\+\s*\d+)?)\s*关\s*门/gi
  const rows = []
  let searchStart = 0

  for (const cutoffMatch of body.matchAll(cutoffPattern)) {
    if (rows.length >= targetCount) break
    const segment = body.slice(searchStart, cutoffMatch.index)
    const targetClockMatches = clockMatches(segment)
    const targetClockTime = targetClockMatches[targetClockMatches.length - 1] || ''
    const targetClockNeedle = targetClockTime.split('+')[0]
    const targetClockIndex = targetClockNeedle ? segment.lastIndexOf(targetClockNeedle) : -1
    const durationMatchesBeforeClock = targetClockIndex >= 0 ? durationMatches(segment.slice(0, targetClockIndex)) : durationMatches(segment)
    const targetElapsedText = durationMatchesBeforeClock.length >= 2
      ? durationMatchesBeforeClock[durationMatchesBeforeClock.length - 1]
      : elapsedTextFromClockPair(startClock, targetClockTime)

    rows.push({
      id: rows.length === targetCount - 1 ? 'FINISH' : `CP${rows.length + 1}`,
      targetElapsedText,
      targetClockTime,
      cutoffElapsedText: cleanDuration(cutoffMatch[1]),
      cutoffClockTime: cleanClock(cutoffMatch[2]),
      debug: {
        source: 'sequential-cutoff-pair',
        segment,
        cutoff: cutoffMatch[0],
      },
    })
    searchStart = cutoffMatch.index + cutoffMatch[0].length
  }

  return rows.map((row, index) => {
    const isFinish = targetCount > 0 && index === targetCount - 1
    return {
      ...row,
      id: isFinish ? 'FINISH' : row.id,
    }
  })
}

function normalizePlanTextForSequence(textValue) {
  return normalizeOcrText(textValue)
    .replace(/关\s*门/g, '关门')
    .replace(/\b(\d{1,2})(\d{2})m\b/g, '$1h$2m')
    .replace(/\s+/g, ' ')
}

function applyOcrRows(rows) {
  for (const ocrRow of rows) {
    const row = [...els.stationRows.querySelectorAll('tr')].find((item) => value(item, 'id') === ocrRow.id)
    if (!row) continue
    setValue(row, 'targetElapsedText', ocrRow.targetElapsedText || value(row, 'targetElapsedText'))
    setValue(row, 'targetClockTime', ocrRow.targetClockTime || value(row, 'targetClockTime'))
    setValue(row, 'cutoffElapsedText', ocrRow.cutoffElapsedText || value(row, 'cutoffElapsedText'))
    setValue(row, 'cutoffClockTime', ocrRow.cutoffClockTime || value(row, 'cutoffClockTime'))
  }
}

function applyAiPlan() {
  try {
    const plan = parseJsonFromText(els.aiPlanInput.value)
    applyPlanObject(plan)
  } catch (error) {
    setAiPlanStatus(`导入失败：${error.message || error}`, 'error')
  }
}

function applyPlanObject(plan) {
  const stations = Array.isArray(plan) ? plan : plan.stations
  if (!Array.isArray(stations)) throw new Error('JSON 中缺少 stations 数组')

  if (plan.startClockTime) {
    els.startTime.value = plan.startClockTime
    state.startTimeSource = 'ai'
    updateStartTimeSource()
  }

  clearPlanFields()
  const rows = stations.map((station, index) => normalizeAiStation(station, index, stations.length))
  state.aiPlanById = new Map(rows.map((row) => [row.id, row]))
  applyOcrRows(rows)
  syncClockFields()
  setAiPlanStatus(`已导入 ${rows.length} 个站点计划，请核对表格后生成 JSON`, 'ok')
}

async function runCloudAiPlan() {
  try {
    if (!state.gpx) throw new Error('请先上传 GPX')
    if (!state.imageFile) throw new Error('请先上传计划图片')
    const apiKey = els.geminiApiKey.value.trim()
    if (!apiKey) throw new Error('请填写 Gemini API Key')

    els.runCloudAi.disabled = true
    setAiPlanStatus('正在上传计划图片给 Gemini 解析...', '')

    const model = (els.geminiModel.value || 'gemini-2.5-flash').trim()
    const imagePart = await imageFileToInlineData(state.imageFile)
    const prompt = buildCloudPlanPrompt()
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: prompt },
            { inline_data: imagePart },
          ],
        }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Gemini 请求失败 ${response.status}: ${errorText.slice(0, 300)}`)
    }

    const data = await response.json()
    const textValue = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
    if (!textValue) throw new Error('Gemini 没有返回文本')
    els.aiPlanInput.value = textValue
    const plan = parseJsonFromText(textValue)
    applyPlanObject(plan)
    generatePackage()
    downloadJson()
    setAiPlanStatus('云端识别完成，已导入计划、生成并下载 race-package.json；请核对输出内容', 'ok')
  } catch (error) {
    setAiPlanStatus(`云端识别失败：${error.message || error}`, 'error')
  } finally {
    els.runCloudAi.disabled = false
  }
}

function buildCloudPlanPrompt() {
  const stationList = [...els.stationRows.querySelectorAll('tr')].map((row) => ({
    id: value(row, 'id'),
    name: value(row, 'name'),
    routeDistanceKm: numberOrNull(value(row, 'routeDistanceKm')),
  }))

  return `你是越野赛计划图解析助手。请只解析我上传的计划图片，GPX 已经由网页本地解析，不需要你处理 GPX。

必须按下面站点顺序输出，id 不要改：
${JSON.stringify(stationList, null, 2)}

只输出 JSON，不要 Markdown 代码块，不要解释。

JSON 结构：
{
  "startClockTime": "HH:mm",
  "stations": [
    {
      "id": "CP1",
      "name": "站点名",
      "targetElapsedMin": 0,
      "targetClockTime": "HH:mm 或 HH:mm+1",
      "cutoffElapsedMin": 0,
      "cutoffClockTime": "HH:mm 或 HH:mm+1",
      "segmentDistanceKm": 0,
      "segmentGainM": 0,
      "segmentLossM": 0,
      "segmentElapsedMin": 0,
      "segmentPaceSecPerKm": 0
    }
  ],
  "warnings": []
}

解析规则：
1. 起点行“当日时间”是 startClockTime。
2. 每个 CP/终点读取“累计时间”为 targetElapsedMin，“当日时间”为 targetClockTime。
3. 灰色“xx关门”分别是 cutoffElapsedMin 和 cutoffClockTime。
4. 4h=240，58min=58，1h18m=78。
5. 00:00+1 表示第二天，保留 +1。
6. 如果累计时间不清楚，用 targetClockTime - startClockTime 反推 targetElapsedMin。
7. 如果关门累计时间不清楚，用 cutoffClockTime - startClockTime 反推 cutoffElapsedMin。
8. 看不清填 null，并写入 warnings。
9. 输出 stations 数量和上面的站点列表一致，终点 id 必须是 FINISH。`
}

async function imageFileToInlineData(file) {
  const dataUrl = await fileToDataUrl(file)
  const [meta, data] = dataUrl.split(',')
  const mimeType = meta.match(/^data:(.*?);base64$/)?.[1] || file.type || 'image/png'
  return { mime_type: mimeType, data }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function normalizeAiStation(station, index, total) {
  const id = station.id || station.cp || (index === total - 1 ? 'FINISH' : `CP${index + 1}`)
  return {
    id: normalizeStationId(id),
    targetElapsedText: station.targetElapsedText || minutesToElapsedText(station.targetElapsedMin),
    targetClockTime: station.targetClockTime || station.targetTime || '',
    cutoffElapsedText: station.cutoffElapsedText || minutesToElapsedText(station.cutoffElapsedMin),
    cutoffClockTime: station.cutoffClockTime || station.cutoffTime || '',
    segmentPlan: {
      distanceKm: numberOrNull(station.segmentDistanceKm),
      gainM: numberOrNull(station.segmentGainM),
      lossM: numberOrNull(station.segmentLossM),
      elapsedMin: numberOrNull(station.segmentElapsedMin),
      paceSecPerKm: numberOrNull(station.segmentPaceSecPerKm),
    },
  }
}

function normalizeStationId(id) {
  const textValue = String(id || '').trim().toUpperCase()
  if (/终点|FINISH|END/.test(textValue)) return 'FINISH'
  const match = textValue.match(/CP\s*(\d+)/)
  return match ? `CP${Number(match[1])}` : textValue
}

function parseJsonFromText(textValue) {
  const text = String(textValue || '').trim()
  if (!text) throw new Error('请先粘贴 AI 输出的 JSON')
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = fenced ? fenced[1].trim() : text.slice(text.indexOf('{') >= 0 ? text.indexOf('{') : 0)
  return JSON.parse(raw)
}

async function copyAiPrompt() {
  const prompt = `请只解析我上传的越野赛计划图片，不要解析 GPX，最终只输出 JSON，不要 Markdown 代码块。

输出结构：
{
  "startClockTime": "HH:mm",
  "stations": [
    {
      "id": "CP1",
      "name": "站点名",
      "segmentDistanceKm": 0,
      "segmentGainM": 0,
      "segmentLossM": 0,
      "segmentElapsedMin": 0,
      "segmentPaceSecPerKm": 0,
      "targetElapsedMin": 0,
      "targetClockTime": "HH:mm 或 HH:mm+1",
      "cutoffElapsedMin": 0,
      "cutoffClockTime": "HH:mm 或 HH:mm+1"
    }
  ],
  "warnings": []
}

规则：
1. 从起点行读取 startClockTime。
2. 每个 CP/终点读取分段距离、爬升、下降、分段时间、累计时间、当日时间、关门累计时间、关门当日时间。
3. 终点 id 必须是 FINISH。
4. 4h 表示 240 分钟，58min 表示 58 分钟，00:00+1 表示第二天。
5. targetElapsedMin 优先来自累计时间；如果不清楚，用 targetClockTime - startClockTime 反推。
6. cutoffElapsedMin 优先来自灰色“xx关门”；如果不清楚，用 cutoffClockTime - startClockTime 反推。
7. 看不清的字段填 null，并在 warnings 说明。
8. 最终只输出 JSON。`

  await navigator.clipboard.writeText(prompt)
  setAiPlanStatus('已复制图片解析提示词，可以发给云端 AI 使用', 'ok')
}

function setAiPlanStatus(textValue, className) {
  els.aiPlanStatus.textContent = textValue
  els.aiPlanStatus.className = `mini-status ${className || ''}`.trim()
}

function clearPlanFields() {
  for (const row of els.stationRows.querySelectorAll('tr')) {
    setValue(row, 'targetElapsedText', '')
    setValue(row, 'targetClockTime', '')
    setValue(row, 'cutoffElapsedText', '')
    setValue(row, 'cutoffClockTime', '')
  }
}

function isReliablePlanRows(rows, tableRowCount) {
  const filledRows = rows.filter((row) => row.targetElapsedText || row.targetClockTime || row.cutoffElapsedText || row.cutoffClockTime)
  if (filledRows.length < Math.min(3, tableRowCount)) return false

  const signatureCounts = new Map()
  for (const row of filledRows) {
    const signature = [row.targetElapsedText, row.targetClockTime, row.cutoffElapsedText, row.cutoffClockTime].join('|')
    signatureCounts.set(signature, (signatureCounts.get(signature) || 0) + 1)
  }
  const maxDuplicate = Math.max(...signatureCounts.values())
  if (filledRows.length >= 5 && maxDuplicate > Math.ceil(filledRows.length * 0.35)) return false

  const elapsedValues = filledRows.map((row) => parseElapsed(row.targetElapsedText)).filter((value) => value !== null)
  for (let index = 1; index < elapsedValues.length; index += 1) {
    if (elapsedValues[index] < elapsedValues[index - 1]) return false
  }
  return true
}

function setOcrStatus(textValue, className) {
  els.ocrStatus.textContent = textValue
  els.ocrStatus.className = `ocr-status ${className || ''}`.trim()
}

function rebuildFromGpx() {
  const sampleEveryM = Number(els.sampleEvery.value)
  const processed = buildRouteModel(state.gpx, sampleEveryM)
  state.gpx = { ...state.gpx, ...processed }
  fillRaceForm()
  renderSummary()
  renderStations(state.gpx.stations)
  els.generateJson.disabled = false
  els.parseStatus.textContent = `已解析 ${state.gpx.trackPoints.length} 点`
}

function matchTargetGain() {
  if (!state.gpx?.trackPoints?.length) {
    els.parseStatus.textContent = '请先上传 GPX'
    return
  }

  const targetGain = Number(String(els.targetGain.value).replace(/[^\d.]/g, ''))
  if (!Number.isFinite(targetGain) || targetGain <= 0) {
    els.parseStatus.textContent = '请输入官方总爬升'
    return
  }

  let best = null
  for (let radius = 0; radius <= 12; radius += 1) {
    for (let deadband = 0; deadband <= 16; deadband += 1) {
      const result = calculateElevationGainLoss(state.gpx.trackPoints, {
        smoothingRadiusPoints: radius,
        deadbandM: deadband,
      })
      const diff = Math.abs(result.gainM - targetGain)
      if (!best || diff < best.diff) best = { ...result, radius, deadband, diff }
    }
  }

  state.customElevationProfile = {
    label: `已校准 ${Math.round(best.gainM)}m`,
    smoothingRadiusPoints: best.radius,
    deadbandM: best.deadband,
    targetGainM: Math.round(targetGain),
    matchedGainM: Math.round(best.gainM),
    matchedLossM: Math.round(best.lossM),
    diffM: Math.round(best.diff),
  }
  els.elevationProfile.value = 'custom'
  rebuildFromGpx()
  els.parseStatus.textContent = `已匹配官方爬升：${Math.round(best.gainM)}m，差 ${Math.round(best.diff)}m`
}

function parseGpx(xmlText, fileName) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml')
  const parserError = doc.querySelector('parsererror')
  if (parserError) throw new Error('GPX 解析失败')

  const trackName = text(doc.querySelector('trk > name')) || stripExt(fileName)
  const trackPoints = [...doc.querySelectorAll('trkpt')].map((node, rawIndex) => ({
    rawIndex,
    lat: round(Number(node.getAttribute('lat')), 7),
    lon: round(Number(node.getAttribute('lon')), 7),
    eleM: numberOrNull(text(node.querySelector('ele'))),
  }))

  const waypoints = [...doc.querySelectorAll('wpt')].map((node, index) => ({
    index,
    id: waypointId(text(node.querySelector('name')), index),
    name: waypointName(text(node.querySelector('name')), index),
    sourceName: text(node.querySelector('name')) || `WPT${index + 1}`,
    lat: round(Number(node.getAttribute('lat')), 7),
    lon: round(Number(node.getAttribute('lon')), 7),
    eleM: numberOrNull(text(node.querySelector('ele'))),
  }))

  return { fileName, trackName, trackPoints, waypoints }
}

function buildRouteModel(gpx, sampleEveryM) {
  let distanceM = 0
  const elevationProfile = getElevationProfile()
  const elevationModel = calculateElevationSeries(gpx.trackPoints, elevationProfile)
  const smoothedElevation = elevationModel.smoothedElevation
  const enriched = gpx.trackPoints.map((point, index) => {
    if (index > 0) {
      const prev = gpx.trackPoints[index - 1]
      distanceM += haversineM(prev, point)
    }
    return {
      ...point,
      smoothedEleM: smoothedElevation[index] === null ? null : round(smoothedElevation[index], 1),
      distanceKm: round(distanceM / 1000, 3),
      gainM: Math.round(elevationModel.gainSeries[index]),
      lossM: Math.round(elevationModel.lossSeries[index]),
    }
  })

  let stations = gpx.waypoints
    .map((waypoint) => {
      const nearest = nearestTrackPoint(waypoint, enriched)
      const isFinishWaypoint = isNearFinish(nearest, enriched) || /终点|終点|finish/i.test(waypoint.name)
      return {
        id: isFinishWaypoint ? 'FINISH' : waypoint.id,
        name: waypoint.name,
        kind: isFinishWaypoint ? 'finish' : 'checkpoint',
        lat: waypoint.lat,
        lon: waypoint.lon,
        routePointRawIndex: nearest.rawIndex,
        routeDistanceKm: nearest.distanceKm,
        routeGainM: nearest.gainM,
        routeLossM: nearest.lossM,
        targetElapsedMin: null,
        targetClockTime: '',
        cutoffElapsedMin: null,
        cutoffClockTime: '',
      }
    })
    .sort((a, b) => a.routeDistanceKm - b.routeDistanceKm)

  const finish = enriched[enriched.length - 1]
  const finishStation = stations.find((station) => station.id === 'FINISH')
  if (finishStation) {
    finishStation.name = finishStation.name || '终点'
    finishStation.kind = 'finish'
  } else {
    stations.push({
      id: 'FINISH',
      name: '终点',
      kind: 'finish',
      lat: finish.lat,
      lon: finish.lon,
      routePointRawIndex: finish.rawIndex,
      routeDistanceKm: finish.distanceKm,
      routeGainM: finish.gainM,
      routeLossM: finish.lossM,
      targetElapsedMin: null,
      targetClockTime: '',
      cutoffElapsedMin: null,
      cutoffClockTime: '',
    })
  }
  stations = dedupeStations(stations)

  const keep = new Set([0, enriched.length - 1, ...stations.map((s) => s.routePointRawIndex)])
  const routePoints = []
  let lastM = -Infinity
  for (const point of enriched) {
    const currentM = point.distanceKm * 1000
    if (keep.has(point.rawIndex) || currentM - lastM >= sampleEveryM) {
      routePoints.push({
        i: routePoints.length,
        rawIndex: point.rawIndex,
        lat: point.lat,
        lon: point.lon,
        eleM: point.eleM,
        smoothedEleM: point.smoothedEleM,
        distanceKm: point.distanceKm,
        gainM: point.gainM,
        lossM: point.lossM,
        stationId: null,
      })
      lastM = currentM
    }
  }

  for (const station of stations) {
    const routePoint = nearestRoutePointByRawIndex(station.routePointRawIndex, routePoints)
    station.routePointIndex = routePoint.i
    routePoint.stationId = station.id
  }

  return {
    enrichedTrackPoints: enriched,
    stations,
    routePoints,
    totalDistanceKm: round(distanceM / 1000, 3),
    totalGainM: Math.round(elevationModel.gainM),
    totalLossM: Math.round(elevationModel.lossM),
    rawGainM: Math.round(elevationModel.rawGainM),
    rawLossM: Math.round(elevationModel.rawLossM),
    minElevationM: Math.min(...enriched.map((p) => p.eleM).filter((n) => n !== null)),
    maxElevationM: Math.max(...enriched.map((p) => p.eleM).filter((n) => n !== null)),
    bounds: bounds(enriched),
    sampleEveryM,
    elevationProcessing: {
      method: 'moving_average_with_deadband',
      profile: els.elevationProfile.value,
      label: elevationProfile.label,
      smoothingRadiusPoints: elevationProfile.smoothingRadiusPoints,
      deadbandM: elevationProfile.deadbandM,
    },
  }
}

function fillRaceForm() {
  els.raceName.value = state.gpx.trackName
  els.shortName.value = suggestShortName(state.gpx.trackName)
  els.raceId.value = slugify(state.gpx.trackName || stripExt(state.fileName))
}

function renderSummary() {
  els.routeSummary.innerHTML = ''
  const stats = [
    ['距离', `${state.gpx.totalDistanceKm} km`],
    ['爬升', `${state.gpx.totalGainM} m`],
    ['下降', `${state.gpx.totalLossM} m`],
    ['原始爬升', `${state.gpx.rawGainM} m`],
    ['口径', state.gpx.elevationProcessing.label],
    ['采样点', state.gpx.routePoints.length],
  ]
  for (const [label, value] of stats) {
    const item = document.createElement('div')
    item.className = 'stat'
    item.innerHTML = `<span>${label}</span><strong>${value}</strong>`
    els.routeSummary.appendChild(item)
  }
}

function renderStations(stations) {
  els.stationRows.innerHTML = ''
  for (const station of stations) addStationRow(station)
  syncClockFields()
}

function addStationRow(station) {
  const row = document.createElement('tr')
  row.innerHTML = `
    <td><input data-key="id" value="${escapeHtml(station.id)}" /></td>
    <td><input data-key="name" value="${escapeHtml(station.name)}" /></td>
    <td><input data-key="routeDistanceKm" value="${station.routeDistanceKm}" inputmode="decimal" /></td>
    <td><input data-key="routeGainM" value="${station.routeGainM}" inputmode="numeric" /></td>
    <td><input data-key="targetElapsedText" placeholder="待识别" /></td>
    <td><input data-key="targetClockTime" value="${station.targetClockTime || ''}" placeholder="待识别" /></td>
    <td><input data-key="cutoffElapsedText" placeholder="无则空" /></td>
    <td><input data-key="cutoffClockTime" value="${station.cutoffClockTime || ''}" placeholder="无则空" /></td>
  `
  els.stationRows.appendChild(row)
}

function addEmptyStation() {
  addStationRow({
    id: `CP${els.stationRows.children.length + 1}`,
    name: '',
    routeDistanceKm: '',
    routeGainM: '',
    targetClockTime: '',
    cutoffClockTime: '',
  })
}

function loadJiufengPlan() {
  const rows = [...els.stationRows.querySelectorAll('tr')]
  const plan = {
    CP1: { target: '1h07m', targetClock: '08:27' },
    CP2: { target: '2h04m', targetClock: '09:24', cutoff: '3h15m', cutoffClock: '10:35' },
    CP3: { target: '2h52m', targetClock: '10:12', cutoff: '4h15m', cutoffClock: '11:35' },
    CP4: { target: '3h50m', targetClock: '11:10', cutoff: '5h30m', cutoffClock: '12:50' },
    FINISH: { target: '4h45m', targetClock: '12:05', cutoff: '6h45m', cutoffClock: '14:05' },
  }
  for (const row of rows) {
    const id = value(row, 'id')
    const data = plan[id]
    if (!data) continue
    setValue(row, 'targetElapsedText', data.target || '')
    setValue(row, 'targetClockTime', data.targetClock || '')
    setValue(row, 'cutoffElapsedText', data.cutoff || '')
    setValue(row, 'cutoffClockTime', data.cutoffClock || '')
  }
}

function syncClockFields() {
  for (const row of els.stationRows.querySelectorAll('tr')) {
    const targetElapsed = value(row, 'targetElapsedText')
    const cutoffElapsed = value(row, 'cutoffElapsedText')
    if (targetElapsed && !value(row, 'targetClockTime')) setValue(row, 'targetClockTime', clockFromElapsed(targetElapsed))
    if (cutoffElapsed && !value(row, 'cutoffClockTime')) setValue(row, 'cutoffClockTime', clockFromElapsed(cutoffElapsed))
  }
}

function updateStartTimeSource() {
  const labels = {
    empty: '等待识别',
    default: '等待识别',
    ocr: '图片识别',
    ai: 'AI 导入',
    manual: '手动修改',
  }
  els.startTimeSource.textContent = labels[state.startTimeSource] || ''
  els.startTimeSource.className = `field-hint ${state.startTimeSource === 'ocr' ? 'ok' : ''}`.trim()
}

function generatePackage() {
  if (!state.gpx) return
  const stations = [...els.stationRows.querySelectorAll('tr')].map((row) => {
    const id = value(row, 'id')
    const rawIndex = state.gpx.stations.find((s) => s.id === id)?.routePointRawIndex ?? null
    const routePoint = rawIndex === null ? null : nearestRoutePointByRawIndex(rawIndex, state.gpx.routePoints)
    const aiPlan = state.aiPlanById.get(id)
    return {
      id,
      name: value(row, 'name'),
      kind: id === 'FINISH' ? 'finish' : 'checkpoint',
      lat: state.gpx.stations.find((s) => s.id === id)?.lat ?? null,
      lon: state.gpx.stations.find((s) => s.id === id)?.lon ?? null,
      routePointIndex: routePoint?.i ?? null,
      routeDistanceKm: numberOrNull(value(row, 'routeDistanceKm')),
      routeGainM: numberOrNull(value(row, 'routeGainM')),
      routeLossM: state.gpx.stations.find((s) => s.id === id)?.routeLossM ?? null,
      targetElapsedMin: parseElapsed(value(row, 'targetElapsedText')) ?? elapsedFromClock(value(row, 'targetClockTime')),
      targetClockTime: value(row, 'targetClockTime') || clockFromElapsed(value(row, 'targetElapsedText')),
      cutoffElapsedMin: parseElapsed(value(row, 'cutoffElapsedText')) ?? elapsedFromClock(value(row, 'cutoffClockTime')),
      cutoffClockTime: value(row, 'cutoffClockTime') || clockFromElapsed(value(row, 'cutoffElapsedText')),
      segmentPlan: aiPlan?.segmentPlan || null,
    }
  })

  const pkg = {
    schemaVersion: 1,
    packageType: 'trail-race-plan-with-route-index',
    generatedAt: new Date().toISOString(),
    race: {
      id: els.raceId.value || slugify(els.raceName.value),
      name: els.raceName.value || state.gpx.trackName,
      shortName: els.shortName.value || suggestShortName(els.raceName.value),
      startClockTime: els.startTime.value,
      startClockTimeSource: state.startTimeSource,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai',
    },
    sourceFiles: {
      gpx: state.fileName,
      planImage: state.imageName || null,
    },
    sourcePolicy: {
      routeDistanceAndElevation: 'gpx',
      targetAndCutoffTimes: 'planImage_ai_or_manual_input',
      segmentPlan: 'planImage_ai_or_manual_input',
    },
    route: {
      name: state.gpx.trackName,
      rawTrackPointCount: state.gpx.trackPoints.length,
      sampledPointCount: state.gpx.routePoints.length,
      sampleEveryM: state.gpx.sampleEveryM,
      totalDistanceKm: state.gpx.totalDistanceKm,
      totalGainM: state.gpx.totalGainM,
      totalLossM: state.gpx.totalLossM,
      minElevationM: state.gpx.minElevationM,
      maxElevationM: state.gpx.maxElevationM,
      bounds: state.gpx.bounds,
      elevationProcessing: state.gpx.elevationProcessing,
      projection: {
        preferredMethod: 'gps_nearest_route_point_with_forward_window',
        maxTrustedDistanceM: 80,
        fallbackMethod: 'workout_distance_estimate',
        antiJumpBacktrackPoints: 20,
        antiJumpForwardPoints: 120,
      },
    },
    stations,
    routePoints: state.gpx.routePoints,
  }

  state.packageJson = pkg
  els.jsonOutput.value = JSON.stringify(pkg, null, 2)
  els.downloadJson.disabled = false
  els.copyJson.disabled = false
}

function downloadJson() {
  if (!state.packageJson) return
  const blob = new Blob([JSON.stringify(state.packageJson, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${state.packageJson.race.id || 'race-package'}.json`
  link.click()
  URL.revokeObjectURL(link.href)
}

async function copyJson() {
  if (!els.jsonOutput.value) return
  await navigator.clipboard.writeText(els.jsonOutput.value)
  els.copyJson.textContent = '已复制'
  setTimeout(() => (els.copyJson.textContent = '复制'), 1200)
}

function nearestTrackPoint(target, points) {
  let best = points[0]
  let bestDistance = Infinity
  for (const point of points) {
    const distance = haversineM(target, point)
    if (distance < bestDistance) {
      best = point
      bestDistance = distance
    }
  }
  return best
}

function nearestRoutePointByRawIndex(rawIndex, routePoints) {
  return routePoints.reduce((best, point) => {
    return Math.abs(point.rawIndex - rawIndex) < Math.abs(best.rawIndex - rawIndex) ? point : best
  }, routePoints[0])
}

function isNearFinish(point, enriched) {
  const finish = enriched[enriched.length - 1]
  return Math.abs(finish.distanceKm - point.distanceKm) <= 0.3
}

function dedupeStations(stations) {
  const result = []
  for (const station of stations) {
    const duplicate = result.find((item) => {
      if (item.id === station.id) return true
      return Math.abs(item.routeDistanceKm - station.routeDistanceKm) <= 0.05 && (item.kind === 'finish' || station.kind === 'finish')
    })
    if (!duplicate) {
      result.push(station)
    } else if (station.kind === 'finish') {
      Object.assign(duplicate, station, { id: 'FINISH', kind: 'finish' })
    }
  }
  return result
}

function getElevationProfile() {
  if (els.elevationProfile.value === 'custom' && state.customElevationProfile) return state.customElevationProfile
  return ELEVATION_PROFILES[els.elevationProfile.value] || ELEVATION_PROFILES.zepp
}

function calculateElevationGainLoss(points, profile) {
  const series = calculateElevationSeries(points, profile)
  return {
    gainM: series.gainM,
    lossM: series.lossM,
    rawGainM: series.rawGainM,
    rawLossM: series.rawLossM,
  }
}

function calculateElevationSeries(points, profile) {
  const smoothedElevation = smoothElevation(points, profile.smoothingRadiusPoints)
  const gainSeries = []
  const lossSeries = []
  let gainM = 0
  let lossM = 0
  let rawGainM = 0
  let rawLossM = 0
  let elevationReference = smoothedElevation[0]

  for (let index = 0; index < points.length; index += 1) {
    if (index > 0) {
      const point = points[index]
      const prev = points[index - 1]
      if (point.eleM !== null && prev.eleM !== null) {
        const rawDelta = point.eleM - prev.eleM
        if (rawDelta > 0) rawGainM += rawDelta
        if (rawDelta < 0) rawLossM += Math.abs(rawDelta)
      }
      if (smoothedElevation[index] !== null && elevationReference !== null) {
        const delta = smoothedElevation[index] - elevationReference
        // GPX elevation is noisy. A deadband prevents tiny oscillations from inflating total climb.
        if (Math.abs(delta) >= profile.deadbandM) {
          if (delta > 0) gainM += delta
          if (delta < 0) lossM += Math.abs(delta)
          elevationReference = smoothedElevation[index]
        }
      }
    }
    gainSeries.push(gainM)
    lossSeries.push(lossM)
  }

  return { smoothedElevation, gainSeries, lossSeries, gainM, lossM, rawGainM, rawLossM }
}

function smoothElevation(points, radius) {
  if (!radius) return points.map((point) => point.eleM)
  return points.map((point, index) => {
    if (point.eleM === null) return null
    let sum = 0
    let count = 0
    for (let i = Math.max(0, index - radius); i <= Math.min(points.length - 1, index + radius); i += 1) {
      if (points[i].eleM === null) continue
      sum += points[i].eleM
      count += 1
    }
    return count ? sum / count : null
  })
}

function haversineM(a, b) {
  const radius = 6371000
  const toRad = (d) => d * Math.PI / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}

function bounds(points) {
  return points.reduce((box, point) => ({
    minlat: Math.min(box.minlat, point.lat),
    maxlat: Math.max(box.maxlat, point.lat),
    minlon: Math.min(box.minlon, point.lon),
    maxlon: Math.max(box.maxlon, point.lon),
  }), { minlat: Infinity, maxlat: -Infinity, minlon: Infinity, maxlon: -Infinity })
}

function text(node) {
  return node?.textContent?.trim() || ''
}

function value(row, key) {
  return row.querySelector(`[data-key="${key}"]`)?.value.trim() || ''
}

function setValue(row, key, val) {
  const input = row.querySelector(`[data-key="${key}"]`)
  if (input) input.value = val
}

function numberOrNull(value) {
  const number = Number(String(value).replace(/[^\d.-]/g, ''))
  return Number.isFinite(number) ? number : null
}

function normalizeOcrToken(textValue) {
  return String(textValue || '')
    .replace(/[：:]/g, ':')
    .replace(/[Ｏo]/g, '0')
    .replace(/[ｌl]/g, '1')
    .replace(/\s+/g, '')
}

function normalizeOcrText(textValue) {
  return String(textValue || '')
    .replace(/终\s*点/g, 'FINISH')
    .replace(/C\s*P\s*(\d+)/gi, 'CP$1')
    .replace(/[：:]/g, ':')
    .replace(/\s+/g, ' ')
}

function firstDuration(textValue) {
  return durationMatches(textValue)[0] || ''
}

function secondDuration(textValue) {
  return durationMatches(textValue)[1] || ''
}

function durationMatches(textValue) {
  const text = String(textValue || '')
    .replace(/[H]/g, 'h')
    .replace(/[Ｍ]/g, 'm')
  return [...text.matchAll(/(\d{1,2})\s*h(?:\s*(\d{1,2})\s*m?)?/gi)].map((match) => {
    const hours = Number(match[1])
    const minutes = match[2] ? Number(match[2]) : 0
    return minutes ? `${hours}h${minutes}m` : `${hours}h`
  })
}

function firstClock(textValue) {
  return clockMatches(textValue)[0] || ''
}

function secondClock(textValue) {
  return clockMatches(textValue)[1] || ''
}

function clockMatches(textValue) {
  return [...String(textValue || '').matchAll(/(\d{1,2})\s*[:：]\s*(\d{2})(?:\s*\+\s*(\d+))?/g)].map((match) => {
    const suffix = match[3] ? `+${Number(match[3])}` : ''
    return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}${suffix}`
  })
}

function cleanDuration(textValue) {
  const text = String(textValue || '').replace(/\s+/g, '')
  const match = text.match(/(\d{1,2})h(?:(\d{1,2})m)?/i)
  if (!match) return ''
  const hours = Number(match[1])
  const minutes = match[2] ? Number(match[2]) : 0
  return minutes ? `${hours}h${minutes}m` : `${hours}h`
}

function cleanClock(textValue) {
  return firstClock(String(textValue || '').replace(/[-+]*\s*\+\s*/g, '+'))
}

function elapsedTextFromClockPair(startClock, targetClock) {
  const start = clockToAbsoluteMinutes(startClock)
  const target = clockToAbsoluteMinutes(targetClock)
  if (start === null || target === null) return ''
  let diff = target - start
  if (diff < 0) diff += 24 * 60
  const hours = Math.floor(diff / 60)
  const minutes = diff % 60
  return minutes ? `${hours}h${minutes}m` : `${hours}h`
}

function minutesToElapsedText(minutes) {
  if (minutes === null || minutes === undefined || minutes === '') return ''
  const value = Number(minutes)
  if (!Number.isFinite(value)) return ''
  const hours = Math.floor(value / 60)
  const mins = Math.round(value % 60)
  if (hours <= 0) return `${mins}m`
  return mins ? `${hours}h${mins}m` : `${hours}h`
}

function clockToAbsoluteMinutes(clockText) {
  const match = String(clockText || '').match(/(\d{1,2}):(\d{2})(?:\+(\d+))?/)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2]) + Number(match[3] || 0) * 24 * 60
}

function firstNumber(textValue) {
  const match = String(textValue || '').replace(/,/g, '').match(/\d+(\.\d+)?/)
  return match ? Number(match[0]) : null
}

function secondNumber(textValue) {
  const matches = [...String(textValue || '').replace(/,/g, '').matchAll(/\d+(\.\d+)?/g)]
  return matches[1] ? Number(matches[1][0]) : null
}

function parsePace(textValue) {
  const match = String(textValue || '').match(/(\d{1,2})\s*['′]\s*(\d{1,2})/)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

function parseElapsed(textValue) {
  const text = String(textValue || '').trim()
  if (!text) return null
  const hm = text.match(/(?:(\d+)\s*h)?\s*(\d+)\s*m/i)
  if (hm) return Number(hm[1] || 0) * 60 + Number(hm[2])
  const hOnly = text.match(/^(\d+)\s*h$/i)
  if (hOnly) return Number(hOnly[1]) * 60
  const colon = text.match(/(?:(\d+):)?(\d+):(\d+)/)
  if (colon) return Number(colon[1] || 0) * 60 + Number(colon[2]) + Math.round(Number(colon[3]) / 60)
  const num = Number(text)
  return Number.isFinite(num) ? num : null
}

function elapsedFromClock(clockText) {
  const start = parseClock(els.startTime.value)
  const clock = parseClock(clockText)
  if (!start || !clock) return null
  let diff = clock - start
  if (diff < 0) diff += 24 * 60
  return diff
}

function clockFromElapsed(elapsedText) {
  const elapsed = parseElapsed(elapsedText)
  const start = parseClock(els.startTime.value)
  if (elapsed === null || !start) return ''
  const total = (start + elapsed) % (24 * 60)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function parseClock(clockText) {
  const match = String(clockText || '').match(/(\d{1,2}):(\d{2})/)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function waypointId(name, index) {
  return name?.match(/^(CP\d+)/i)?.[1].toUpperCase() || `WPT${index + 1}`
}

function waypointName(name, index) {
  return name?.replace(/^CP\d+\s*/i, '').trim() || `路点 ${index + 1}`
}

function suggestShortName(name) {
  if (!name) return ''
  if (name.includes('九峰')) return '九峰大师'
  return name.replace(/越野|大师赛|最终版|路线|GPX/gi, '').slice(0, 8)
}

function slugify(textValue) {
  return String(textValue || 'race-package')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-|-$/g, '')
}

function stripExt(fileName) {
  return String(fileName || '').replace(/\.[^.]+$/, '')
}

function round(value, digits) {
  return Number(Number(value).toFixed(digits))
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char])
}
