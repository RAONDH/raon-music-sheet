// 기존 기능 지키는 자동 점검 — 명령 하나로 전체를 돌린다:  cd tests && npm install && npm test
// 실제 DB·실제 앱은 건드리지 않는다. 메모리 DB와 다른 포트의 시험 서버를 띄우고, 끝나면 모두 지운다.
const path = require('path')
const { promisify } = require('util')
const exec = promisify(require('child_process').exec)
const { MongoMemoryServer } = require('mongodb-memory-server')

const ROOT = path.join(__dirname, '..')
const results = []
async function check(name, fn) {
  try { await fn(); results.push([true, name]); console.log('  ✓', name) }
  catch (e) { results.push([false, name]); console.log('  ✗', name, '\n     ', e.message) }
}
function eq(actual, expected, what = '') {
  const a = JSON.stringify(actual), b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${what} 기대 ${b} · 실제 ${a}`)
}
function ok(cond, msg) { if (!cond) throw new Error(msg) }

async function main() {
  // 오래 걸리는 문법 검사와 빌드는 처음부터 따로 돌려 두고, 결과는 맨 끝에서 확인한다
  // PracticeTools.jsx 는 점검을 만들기 전(2026-12-18)부터 문법 경고 4개가 있던 파일이라 따로 둔다. 고치면 이 줄을 지운다
  const LINT_DEBT = ['src/components/PracticeTools.jsx']
  const front = (cmd) => exec(cmd, { cwd: path.join(ROOT, 'frontend'), maxBuffer: 1e8 }).then(() => null, (e) => e)
  const lint = front(`npx eslint . ${LINT_DEBT.map((f) => `--ignore-pattern ${f}`).join(' ')}`)
  const build = front('npx vite build --outDir ../tests/.build-check --emptyOutDir')
  // ── 1. 화면 쪽 순수 함수 (곡 검색) ──
  console.log('\n[곡 검색]')
  const { filterSongs, rankBySearch } = await import(path.join(ROOT, 'frontend/src/utils/songSort.js'))
  const S = [
    { title: '천사 찬송하기를' }, { title: '천사들의 노래가' }, { title: '참 반가운 성도여' },
    { title: '물 위를 걷는 자' }, { title: '주 은혜임을', artist: '마커스' }, { title: 'Way Maker', key: 'F' },
  ]
  const find = (q) => rankBySearch(filterSongs(S, q), q).map((s) => s.title)
  await check('검색: 띄어쓰기·대소문자 무시', () => { eq(find('물위'), ['물 위를 걷는 자']); eq(find('way maker'), ['Way Maker']) })
  await check('검색: 초성만 입력 (ㅊㅅ → 천사…)', () => eq(find('ㅊㅅ'), ['천사 찬송하기를', '천사들의 노래가']))
  await check('검색: 초성과 글자 섞기 (천ㅅ, ㅊ사)', () => { eq(find('천ㅅ').length, 2); eq(find('ㅊ사').length, 2) })
  await check('검색: 초성은 이어진 글자만 (ㅊㅅㅎ → 천사 찬송하기를만)', () => eq(find('ㅊㅅㅎ'), ['천사 찬송하기를']))
  await check('검색: 아티스트도 초성으로 (ㅁㅋㅅ)', () => eq(find('ㅁㅋㅅ'), ['주 은혜임을']))
  await check('검색: 제목이 검색어로 시작하는 곡이 위로', () =>
    eq(rankBySearch([{ title: '나의 천사' }, { title: '천사 노래' }], 'ㅊㅅ').map((s) => s.title), ['천사 노래', '나의 천사']))
  await check('검색: 빈 검색어는 전부', () => eq(find('').length, S.length))

  console.log('\n[같은 곡 · 악보 바꾸기]')
  const { findSameSongs } = await import(path.join(ROOT, 'frontend/src/utils/songSort.js'))
  const { sheetSwitch, appendSheets, songSheetChoice } = await import(path.join(ROOT, 'frontend/src/utils/sheets.js'))
  const page = (n) => [{ id: `page-${n}`, type: 'image', url: `https://example.com/${n}.png` }]
  await check('같은 곡: 제목(띄어쓰기 무시)과 아티스트가 같으면 찾고, 아티스트가 다르면 다른 곡', () => {
    const list = [{ title: '주 은혜임을', artist: '마커스' }, { title: '주은혜임을', artist: '' }, { title: '주 은혜임을', artist: '다른 팀' }, { title: '은혜', artist: '마커스' }]
    eq(findSameSongs(list, { title: '주은혜 임을', artist: '마커스' }).length, 2)
    eq(findSameSongs(list, { title: '주 은혜임을', artist: '' }).length, 3, '아티스트를 비운 경우')
    eq(findSameSongs(list, { title: ' ', artist: '' }).length, 0, '빈 제목')
  })
  await check('악보 바꾸기: 고른 악보의 Key로 맞추고 메모는 그대로', () => {
    const song = { key: 'G', sheets: [{ id: 'sheet-g', key: 'G', pages: page(1) }, { id: 'sheet-a', key: 'A', pages: page(2) }, { id: 'sheet-x', key: '', pages: page(3) }] }
    const a = sheetSwitch(song, { notes: '간주 길게' }, 'sheet-a')
    eq(a, { key: 'A', sheetId: 'sheet-a', notes: '간주 길게' })
    eq(songSheetChoice(song, a).keyState, 'match', 'Key 비교')
    eq(sheetSwitch(song, a, 'sheet-g').key, '', '원래 Key 악보면 Key 바꿈 해제')
    eq(sheetSwitch(song, a, 'sheet-x').key, 'A', 'Key 미확인 악보는 Key 그대로')
    eq(sheetSwitch(song, a, ''), { key: '', sheetId: '', notes: '간주 길게' }, '원래대로')
  })

  // ── 2. 서버 (메모리 DB + 시험 포트) ──
  const mongo = await MongoMemoryServer.create()
  process.env.MONGO_URI = mongo.getUri('raon-test')
  process.env.JWT_SECRET = 'test-secret-only-for-tests'
  delete process.env.SMTP_HOST
  const app = require(path.join(ROOT, 'backend/app.js'))
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
  const base = `http://127.0.0.1:${server.address().port}/api`
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    let data = null; try { data = await res.json() } catch { /* 빈 응답 */ }
    return { status: res.status, data }
  }

  try {
    console.log('\n[가입·로그인]')
    let leader, other
    await check('가입: 새 계정 두 개', async () => {
      const a = await call('POST', '/auth/signup', { email: 'leader@example.com', password: 'sample1234' })
      const b = await call('POST', '/auth/signup', { email: 'other@example.com', password: 'sample1234' })
      eq(a.status, 201, '인도자 가입'); eq(b.status, 201, '다른 사람 가입')
      leader = a.data.token; other = b.data.token
    })
    await check('로그인: 맞는 비밀번호는 통과, 틀리면 거절', async () => {
      eq((await call('POST', '/auth/login', { email: 'leader@example.com', password: 'sample1234' })).status, 200)
      ok((await call('POST', '/auth/login', { email: 'leader@example.com', password: 'wrong-pass' })).status >= 400, '틀린 비밀번호가 통과됨')
    })

    console.log('\n[곡·콘티]')
    let songA, songB, setlistId, shareToken
    await check('곡: 두 곡 만들고 목록에 보임', async () => {
      const a = await call('POST', '/songs', { title: '천사 찬송하기를', key: 'F' }, leader)
      const b = await call('POST', '/songs', { title: '참 반가운 성도여', key: 'G' }, leader)
      ok(a.status < 300 && b.status < 300, `곡 만들기 실패 ${a.status}/${b.status}`)
      songA = a.data._id; songB = b.data._id
      const list = await call('GET', '/songs', undefined, leader)
      const songs = Array.isArray(list.data) ? list.data : list.data.songs
      eq(songs.length, 2, '곡 수')
    })
    await check('콘티: 만들고 곡 담기', async () => {
      const c = await call('POST', '/setlists', { name: '주일예배' }, leader)
      ok(c.status < 300, `콘티 만들기 실패 ${c.status}`)
      setlistId = c.data._id
      const add = await call('PUT', `/setlists/${setlistId}/songs`, { songIds: [songA, songB] }, leader)
      ok(add.status < 300, `곡 담기 실패 ${add.status} ${add.data?.message}`)
    })
    await check('콘티: 공유 링크 만들기', async () => {
      const r = await call('POST', `/setlists/${setlistId}/share`, undefined, leader)
      eq(r.status, 200); shareToken = r.data.shareToken; ok(shareToken, '공유 토큰 없음')
    })
    await check('콘티: 새 공유 링크는 잠겨 있고(팀원 전용), 열 수 있음', async () => {
      eq((await call('GET', `/setlists/public/${shareToken}`)).status, 401, '잠긴 링크를 로그인 없이')
      eq((await call('PUT', `/setlists/${setlistId}/share-access`, { open: true }, leader)).status, 200, '링크 열기')
      eq((await call('GET', `/setlists/public/${shareToken}`)).status, 200, '열린 링크를 로그인 없이')
    })

    console.log('\n[한 곡에 악보 여러 개]')
    await check('악보: 예전 방식 악보가 있는 곡에 악보를 더해도 원래 악보와 곡 정보가 남음', async () => {
      const old = await call('POST', '/songs', { title: '예전 곡', key: 'C', bpm: 72, notes: '메모', themes: ['은혜'], sheetImageUrl: 'https://example.com/old.png' }, leader)
      const fresh = (await call('GET', `/songs/${old.data._id}`, undefined, leader)).data
      const r = await call('PUT', `/songs/${old.data._id}`, { sheets: appendSheets(fresh, [{ id: 'band-0001', key: 'D', label: '밴드용', pages: page('band') }, { id: 'empty-001', key: '', label: '', pages: [] }]) }, leader)
      eq(r.status, 200, r.data?.message)
      eq(r.data.sheets.map((s) => [s.key, s.label, s.pages[0].url]), [['', '', 'https://example.com/old.png'], ['D', '밴드용', 'https://example.com/band.png']])
      eq([r.data.title, r.data.key, r.data.bpm, r.data.notes, r.data.themes], ['예전 곡', 'C', 72, '메모', ['은혜']], '곡 정보')
      await call('DELETE', `/songs/${old.data._id}`, undefined, leader)
    })
    await check('악보: 콘티에서 악보를 바꾸면 공유 화면도 바뀌고, 진행·메모는 남고, 되돌릴 수 있음', async () => {
      const song = (await call('PUT', `/songs/${songB}`, { sheets: [{ id: 'sheet-g01', key: 'G', label: '', pages: page('g') }, { id: 'sheet-a01', key: 'A', label: '밴드용', pages: page('a') }] }, leader)).data
      const url = `/setlists/${setlistId}/song-settings/${songB}`
      await call('PUT', url, { key: '', notes: '간주 길게', sheetId: '', flow: [{ part: 'verse', n: 1, times: 1 }] }, leader)
      const shown = async () => { const s = (await call('GET', `/setlists/public/${shareToken}`)).data.songs[1]; return [s.key, s.sheet.id, s.flow.length] }
      eq((await call('PUT', url, sheetSwitch(song, { notes: '간주 길게' }, 'sheet-a01'), leader)).status, 200)
      eq(await shown(), ['A', 'sheet-a01', 1], '바꾼 뒤')
      const after = await call('PUT', url, { key: '', sheetId: '', notes: '간주 길게' }, leader)
      eq(await shown(), ['G', 'sheet-g01', 1], '되돌린 뒤')
      eq(after.status, 200)
    })

    console.log('\n[인도자 따라가기]')
    await check('따라가기: 진행 전에는 진행자 없음', async () => {
      const r = await call('GET', `/setlists/public/${shareToken}/current`)
      eq(r.data.hasPresenter, false); eq(r.data.cue, null, '신호')
    })
    await check('따라가기: 링크만 가진 사람은 곡을 넘길 수 없음(403)', async () => {
      eq((await call('PUT', `/setlists/public/${shareToken}/current`, { index: 1 })).status, 403)
    })
    await check('신호: 진행을 맡기 전에는 보낼 수 없음(409)', async () => {
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '후렴 한 번 더' }, leader)).status, 409)
    })
    await check('따라가기: 인도자가 곡·쪽을 넘기면 팀원이 같은 위치를 봄', async () => {
      const r = await call('PUT', `/setlists/public/${shareToken}/current`, { index: 1, page: 2 }, leader)
      eq(r.status, 200); eq(r.data.isPresenter, true)
      const v = await call('GET', `/setlists/public/${shareToken}/current`)
      eq([v.data.index, v.data.page, v.data.presenterActive], [1, 2, true])
    })

    console.log('\n[인도자 신호]')
    await check('신호: 진행자가 보내면 팀원 화면에서 받음', async () => {
      const r = await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '  후렴   한 번 더 ' }, leader)
      eq(r.status, 200)
      const v = await call('GET', `/setlists/public/${shareToken}/current`)
      eq(v.data.cue.text, '후렴 한 번 더', '신호 문구(빈칸 정리)'); eq(v.data.cue.seq, 1, '신호 번호')
      ok(v.data.cue.ageMs >= 0 && v.data.cue.ageMs < 5000, `보낸 지 시간 이상 ${v.data.cue.ageMs}`)
    })
    await check('신호: 같은 문구를 다시 보내도 새 신호로 셈(번호 오름)', async () => {
      await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '후렴 한 번 더' }, leader)
      eq((await call('GET', `/setlists/public/${shareToken}/current`)).data.cue.seq, 2)
    })
    await check('신호: 콘티 화면 주소로도 보낼 수 있음', async () => {
      const r = await call('PUT', `/setlists/${setlistId}/cue`, { text: '곡 마무리' }, leader)
      eq(r.status, 200); eq(r.data.cue.text, '곡 마무리')
    })
    await check('신호: 20자 넘으면 거절(400)', async () => {
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '가'.repeat(21) }, leader)).status, 400)
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: 5 }, leader)).status, 400)
    })
    await check('신호: 권한 없는 사람·링크만 가진 사람은 못 보냄(403)', async () => {
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '장난' }, other)).status, 403)
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '장난' })).status, 403)
      eq((await call('PUT', `/setlists/${setlistId}/cue`, { text: '장난' }, other)).status, 404)
    })
    await check('신호: 빈 글을 보내면 신호 지우기', async () => {
      await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '' }, leader)
      eq((await call('GET', `/setlists/public/${shareToken}/current`)).data.cue.text, '')
    })
    await check('신호: 신호를 보내도 곡 위치는 그대로', async () => {
      const v = await call('GET', `/setlists/public/${shareToken}/current`)
      eq([v.data.index, v.data.page], [1, 2])
    })
    await check('신호: 비밀번호 걸린 링크는 비밀번호 없이 신호 문구를 못 봄', async () => {
      await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '비밀 신호' }, leader)
      eq((await call('PUT', `/setlists/${setlistId}/share-pin`, { pin: '482193' }, leader)).status, 200, '비밀번호 걸기')
      const anon = await call('GET', `/setlists/public/${shareToken}/current`)
      eq(anon.data.cue, null, '비밀번호 없는 사람의 신호')
      eq(anon.data.index, 1, '곡 위치는 그대로 보임')
      const res = await fetch(`${base}/setlists/public/${shareToken}/current`, { headers: { 'x-share-pin': '482193' } })
      eq((await res.json()).cue?.text, '비밀 신호', '비밀번호 맞는 사람의 신호')
      eq((await call('GET', `/setlists/public/${shareToken}/current`, undefined, leader)).data.cue?.text, '비밀 신호', '팀원(로그인)의 신호')
      await call('PUT', `/setlists/${setlistId}/share-pin`, { pin: '' }, leader)
    })
    await check('신호: 팀원 전용(잠긴) 링크는 로그인 없이 신호 문구를 못 봄', async () => {
      await call('PUT', `/setlists/${setlistId}/share-access`, { open: false }, leader)
      const anon = await call('GET', `/setlists/public/${shareToken}/current`)
      eq(anon.data.cue, null, '로그인 안 한 사람의 신호')
      eq((await call('GET', `/setlists/public/${shareToken}/current`, undefined, leader)).data.cue?.text, '비밀 신호', '팀원(로그인)의 신호')
      await call('PUT', `/setlists/${setlistId}/share-access`, { open: true }, leader)
    })
    await check('신호: 진행을 끝내면 더 못 보냄(409)', async () => {
      eq((await call('POST', `/setlists/${setlistId}/live/release`, undefined, leader)).status, 200)
      eq((await call('PUT', `/setlists/public/${shareToken}/cue`, { text: '후렴 한 번 더' }, leader)).status, 409)
    })
  } finally {
    server.close()
    await require(path.join(ROOT, 'backend/node_modules/mongoose')).disconnect()
    await mongo.stop()
  }

  // ── 3. 화면 빌드·문법 검사 ──
  console.log('\n[화면]')
  const passed = async (job) => { const e = await job; if (e) throw new Error(String(e.stdout || e.stderr || e.message).slice(-1500)) }
  await check('화면: 문법 검사(eslint) 통과', () => passed(lint))
  await check('화면: 빌드 성공', () => passed(build))
  require('fs').rmSync(path.join(__dirname, '.build-check'), { recursive: true, force: true })

  const pass = results.filter((r) => r[0]).length
  console.log(`\n점검 ${pass}/${results.length} 통과`)
  process.exit(pass === results.length ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
