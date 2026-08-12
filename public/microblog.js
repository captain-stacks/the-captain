const RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
]

function npubToHex(npub) {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
  const data = []
  for (let i = npub.indexOf('1') + 1; i < npub.length; i++) {
    const v = CHARSET.indexOf(npub[i])
    if (v < 0) throw new Error('invalid bech32 char')
    data.push(v)
  }
  const payload = data.slice(0, -6) // drop 6-word checksum
  const bytes = []
  let acc = 0, bits = 0
  for (const val of payload) {
    acc = (acc << 5) | val
    bits += 5
    if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff) }
  }
  return bytes.map(b => b.toString(16).padStart(2, '0')).join('')
}

function noteEncode(hexId) {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
  const bytes = hexId.match(/.{2}/g).map(h => parseInt(h, 16))
  const data = []
  let acc = 0, bits = 0
  for (const b of bytes) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) { bits -= 5; data.push((acc >> bits) & 31) }
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31)
  function polymod(values) {
    const GEN = [0x3b6a57b2n, 0x26508e6dn, 0x1ea119fan, 0x3d4233ddn, 0x2a1462b3n]
    let chk = 1n
    for (const v of values) {
      const top = chk >> 25n
      chk = ((chk & 0x1ffffffn) << 5n) ^ BigInt(v)
      for (let i = 0; i < 5; i++) if ((top >> BigInt(i)) & 1n) chk ^= GEN[i]
    }
    return chk
  }
  const hrp = 'note'
  const hrpExpand = [...hrp].map(c => c.charCodeAt(0) >> 5)
    .concat([0], [...hrp].map(c => c.charCodeAt(0) & 31))
  const checksum = polymod([...hrpExpand, ...data, 0, 0, 0, 0, 0, 0]) ^ 1n
  const ckWords = []
  for (let i = 5; i >= 0; i--) ckWords.push(Number((checksum >> BigInt(i * 5)) & 31n))
  return 'note1' + [...data, ...ckWords].map(v => CHARSET[v]).join('')
}

function neventEncode(hexId, relayUrl) {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
  // Build TLV-encoded payload: type 0 (event_id) + type 1 (relay)
  const tlvData = []
  // Type 0: event_id (32 bytes)
  tlvData.push(0) // type
  tlvData.push(32) // length
  const eventBytes = hexId.match(/.{2}/g).map(h => parseInt(h, 16))
  tlvData.push(...eventBytes)
  // Type 1: relay (optional)
  if (relayUrl) {
    tlvData.push(1) // type
    const relayBytes = new TextEncoder().encode(relayUrl)
    tlvData.push(relayBytes.length) // length
    tlvData.push(...relayBytes)
  }
  
  // Convert to 5-bit encoding
  const data = []
  let acc = 0, bits = 0
  for (const b of tlvData) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) { bits -= 5; data.push((acc >> bits) & 31) }
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31)
  
  // Calculate bech32 checksum
  function polymod(values) {
    const GEN = [0x3b6a57b2n, 0x26508e6dn, 0x1ea119fan, 0x3d4233ddn, 0x2a1462b3n]
    let chk = 1n
    for (const v of values) {
      const top = chk >> 25n
      chk = ((chk & 0x1ffffffn) << 5n) ^ BigInt(v)
      for (let i = 0; i < 5; i++) if ((top >> BigInt(i)) & 1n) chk ^= GEN[i]
    }
    return chk
  }
  const hrp = 'nevent'
  const hrpExpand = [...hrp].map(c => c.charCodeAt(0) >> 5)
    .concat([0], [...hrp].map(c => c.charCodeAt(0) & 31))
  const checksum = polymod([...hrpExpand, ...data, 0, 0, 0, 0, 0, 0]) ^ 1n
  const ckWords = []
  for (let i = 5; i >= 0; i--) ckWords.push(Number((checksum >> BigInt(i * 5)) & 31n))
  return 'nevent1' + [...data, ...ckWords].map(v => CHARSET[v]).join('')
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function isImageUrl(url) {
  return /.(jpg|jpeg|png|gif|webp|avif|svg)([?#].*)?$/i.test(url) ||
    /^https?:\/\/(i\.nostr\.build|nostr\.build|void\.cat|imgprxy\.de|image\.nostr\.build)\//i.test(url)
}

function renderContent(text) {
  const urlRe = /https?:\/\/[^\s]+/g
  const parts = []
  let last = 0, m
  while ((m = urlRe.exec(text)) !== null) {
    if (m.index > last) parts.push({ type: 'text', val: text.slice(last, m.index) })
    // strip trailing punctuation that's unlikely part of the URL
    let url = m[0].replace(/[.,;:!?)'"]+$/, '')
    parts.push({ type: 'url', val: url })
    last = m.index + url.length + (m[0].length - url.length)
  }
  if (last < text.length) parts.push({ type: 'text', val: text.slice(last) })

  return parts.map(p => {
    if (p.type === 'text') {
      return escapeHtml(p.val).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br>')
    }
    const url = escapeHtml(p.val)
    if (isImageUrl(p.val)) {
      return '<img src="' + url + '" alt="" loading="lazy">'
    }
    return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>'
  }).join('')
}

function insertPost(article) {
  const container = document.getElementById('posts')
  const ts = parseInt(article.dataset.ts)
  for (const el of container.querySelectorAll('.microblog-post')) {
    if (parseInt(el.dataset.ts) < ts) {
      container.insertBefore(article, el)
      return
    }
  }
  container.appendChild(article)
}

function renderPost(event, relay) {
  const date = new Date(event.created_at * 1000)
  const dateStr = date.toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const nevent = neventEncode(event.id, relay)
  const article = document.createElement('article')
  article.className = 'microblog-post'
  article.dataset.ts = event.created_at
  article.innerHTML =
    '<div class="microblog-content"><p>' + renderContent(event.content) + '</p></div>' +
    '<div class="microblog-meta">' +
      '<time datetime="' + date.toISOString() + '">' + dateStr + '</time>' +
      '<a class="mute" href="https://njump.me/' + nevent + '" target="_blank" rel="noopener noreferrer" title="View on Nostr">&#x2197; view on nostr</a>' +
    '</div>'
  return article
}

function loadPosts() {
  const pubkey = npubToHex(NPUB)
  const since = Math.floor(Date.now() / 1000) - 14 * 24 * 60 * 60
  const loading = document.getElementById('loading')
  const seen = new Set()
  const reactedTo = new Set()
  const renderedNotes = new Map() // event id -> article element
  let eoseCount = 0
  let gotAny = false

  function onFirst() {
    if (!gotAny) { gotAny = true; loading.remove() }
  }

  function onAllEose() {
    onFirst()
    // Sweep for any reacted-to notes that arrived before their reaction
    for (const [id, el] of renderedNotes) {
      if (reactedTo.has(id)) el.remove()
    }
    const container = document.getElementById('posts')
    if (!container.querySelector('.microblog-post')) {
      container.innerHTML = '<p>No posts found.</p>'
    }
  }

  for (const url of RELAYS) {
    let done = false
    const finish = () => { if (!done) { done = true; if (++eoseCount === RELAYS.length) onAllEose() } }
    try {
      const ws = new WebSocket(url)
      const rxSubId = 'rx' + Math.random().toString(36).slice(2)
      const noteSubId = 'mb' + Math.random().toString(36).slice(2)
      ws.onopen = () => {
        ws.send(JSON.stringify(['REQ', rxSubId, { kinds: [7], authors: [pubkey], since }]))
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN)
            ws.send(JSON.stringify(['REQ', noteSubId, { kinds: [1], authors: [pubkey], since }]))
        }, 500)
      }
      ws.onmessage = ({ data }) => {
        let msg
        try { msg = JSON.parse(data) } catch { return }
        if (msg[0] === 'EVENT') {
          const e = msg[2]
          if (msg[1] === rxSubId && e.kind === 7) {
            const eTag = e.tags.find(t => t[0] === 'e')
            if (eTag) reactedTo.add(eTag[1])
          } else if (msg[1] === noteSubId && e.kind === 1) {
            const isReply = e.tags.some(t => t[0] === 'e')
            const isMention = e.tags.some(t => t[0] === 'p')
            if (!seen.has(e.id) && !isReply && !isMention && !reactedTo.has(e.id)) {
              seen.add(e.id)
              onFirst()
              const article = renderPost(e, url)
              renderedNotes.set(e.id, article)
              insertPost(article)
            }
          }
        } else if (msg[0] === 'EOSE' && msg[1] === noteSubId) {
          ws.close()
          finish()
        }
      }
      ws.onerror = finish
      ws.onclose = finish
    } catch (_) {
      finish()
    }
  }

  setTimeout(() => {
    if (!gotAny) loading.textContent = 'Failed to load posts.'
  }, 15000)
}

loadPosts()
