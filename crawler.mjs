#!/usr/bin/env node
/**
IndieWeb Crawler — Node.js script (HTML-only)
Now includes domain-level filtering:
only crawls domains that have a valid /blog endpoint (HTTP 200)
*/

import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import fetch from 'node-fetch';
import AbortController from 'abort-controller';
import readline from 'readline';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (query) => new Promise(resolve => rl.question(query, resolve));

const args = process.argv.slice(2);
const seeds = args.filter(a => a.startsWith('http'));
const depthArg = args.find(a => a.startsWith('--depth'));
const concArg = args.find(a => a.startsWith('--concurrency'));
const depthLimit = depthArg ? Number(depthArg.split('=')[1]) || 2 : 2;
const concurrency = concArg ? Number(concArg.split('=')[1]) || 3 : 3;
const MAX_PAGES_PER_DOMAIN = 10;
const FETCH_TIMEOUT = 10000;
const output = path.resolve(process.cwd(), 'crawl-results.json');

console.log('Starting crawl with seeds:', seeds);
console.log('Depth limit:', depthLimit, 'Concurrency:', concurrency);

let results = [];
let seen = new Set();
let visitedStatus = new Map();
let queue = [];
let promptedDomains = new Set();
try {
  if (fs.existsSync(output)) {
    const data = JSON.parse(fs.readFileSync(output, 'utf8'));
    results = data.pages || [];
    queue = data.queue || [];
    for (const page of results) {
      seen.add(page.url);
      visitedStatus.set(page.url, page.visited || false);
    }
    console.log(`Loaded ${results.length} previously crawled pages.`);
    console.log(`Loaded queue with ${queue.length} URLs.`);
  }
} catch (err) {
  console.error('Failed to load previous results:', err.message);
}

const domainVisitCount = new Map();
const domainBlacklist = new Set(['cozynet.org', 'nergen.net', 'protocol7.xyz', 'kill-9.xyz']);
const blogCheckCache = new Map(); // domain -> boolean

async function hasBlogEndpoint(domain) {
  if (blogCheckCache.has(domain)) return blogCheckCache.get(domain);

  const url = `https://${domain}/blog`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    clearTimeout(timeout);
    const ok = res.ok && res.status === 200 && (res.headers.get('content-type') || '').includes('text/html');
    blogCheckCache.set(domain, ok);
    //if (!ok) console.log(`No /blog found for ${domain} (${res.status})`);
    if (ok) console.log(url);
    return ok;
  } catch (e) {
    clearTimeout(timeout);
    blogCheckCache.set(domain, false);
    console.log(`Error checking /blog for ${domain}: ${e.message}`);
    return false;
  }
}

async function confirmDomain(url) {
  try {
    const hostname = new URL(url).hostname;
    if (promptedDomains.has(hostname)) return true;

    const hasBlog = await hasBlogEndpoint(hostname);
    if (!hasBlog) return false;

    const answer = await question(`Do you want to visit the domain ${hostname}? (y/n) `);
    if (answer.toLowerCase() === 'y') {
      promptedDomains.add(hostname);
      return true;
    }
    console.log(`Skipping domain: ${hostname}`);
    return false;
  } catch {
    return false;
  }
}

function isBlacklisted(url) {
  try {
    const hostname = new URL(url).hostname;
    const blacklisted = domainBlacklist.has(hostname);
    if (blacklisted) console.log(`Skipping blacklisted domain: ${hostname}`);
    return blacklisted;
  } catch {
    console.log(`Invalid URL skipped: ${url}`);
    return true;
  }
}

function domainLimitReached(url) {
  try {
    const hostname = new URL(url).hostname;
    const count = domainVisitCount.get(hostname) || 0;
    if (count >= MAX_PAGES_PER_DOMAIN) {
      console.log(`Domain limit reached for ${hostname} (${count}/${MAX_PAGES_PER_DOMAIN})`);
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function recordDomainVisit(url) {
  const hostname = new URL(url).hostname;
  const count = domainVisitCount.get(hostname) || 0;
  domainVisitCount.set(hostname, count + 1);
  console.log(`Domain ${hostname} visited ${count + 1}/${MAX_PAGES_PER_DOMAIN}`);
}

function parseHTML(html) {
  try {
    const dom = new JSDOM(html);
    const styles = dom.window.document.querySelectorAll('link[rel="stylesheet"], style');
    styles.forEach(s => s.remove());
    return dom.window.document;
  } catch {
    console.error('Failed to parse HTML');
    return null;
  }
}

function extractLinks(doc, baseUrl) {
  if (!doc) return [];
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  const base = new URL(baseUrl);
  const urls = anchors.map(a => {
    try { return new URL(a.getAttribute('href'), base).toString(); } catch { return null; }
  }).filter(Boolean);
  return urls.map(u => u.split('#')[0]);
}

async function saveProgress() {
  try {
    const dataToSave = {
      pages: results.map(r => ({ ...r, visited: visitedStatus.get(r.url) || false })),
      queue
    };
    fs.writeFileSync(output, JSON.stringify(dataToSave, null, 2));
    console.log(`Progress saved. Total pages: ${results.length}, queue length: ${queue.length}`);
  } catch (err) {
    console.error('Error saving progress:', err.message);
  }
}

async function timedFetch(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response;
  } catch (e) {
    console.error(`Timeout or fetch error for ${url}:`, e.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function crawl(startUrls) {
  if (queue.length === 0) {
    queue = startUrls.map(u => ({ url: u, depth: 0 }));
  }

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item || seen.has(item.url) || isBlacklisted(item.url) || domainLimitReached(item.url)) continue;

      const domain = new URL(item.url).hostname;
      const hasBlog = await hasBlogEndpoint(domain);
      if (!hasBlog) continue;

      if (!await confirmDomain(item.url)) continue;

      if (!seeds.includes(item.url)) seen.add(item.url);
      recordDomainVisit(item.url);

      console.log(`Crawling (depth ${item.depth}): ${item.url}`);
      try {
        const res = await timedFetch(item.url, { redirect: 'follow', headers: { 'User-Agent': 'IndieWebCrawler/1.0' } });
        if (!res) continue;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('text/html')) {
          console.log('Skipping non-HTML content:', item.url);
          continue;
        }
        const html = await res.text();
        const doc = parseHTML(html);
        const title = doc?.querySelector('title')?.textContent?.trim() || null;
        const links = extractLinks(doc, item.url);
        console.log(`Found ${links.length} links on ${item.url}`);
        const page = {
          url: item.url,
          depth: item.depth,
          title,
          links: links.slice(0, 200),
          fetchedAt: new Date().toISOString(),
          visited: true
        };
        results.push(page);
        visitedStatus.set(item.url, true);
        if (item.depth + 1 <= depthLimit) {
          for (const l of links) {
            const normalized = l.split('#')[0];
            if (!seen.has(normalized) && !isBlacklisted(normalized) && !domainLimitReached(normalized)) {
              queue.push({ url: normalized, depth: item.depth + 1 });
              if (!visitedStatus.has(normalized)) visitedStatus.set(normalized, false);
              console.log(`Queued: ${normalized} (depth ${item.depth + 1})`);
            }
          }
        }
        await saveProgress();
      } catch (e) {
        console.error('Error fetching', item.url, e.message);
      }
    }
  }

  const workers = Array.from({ length: concurrency }).map(() => worker());
  await Promise.all(workers);
  rl.close();
}

if (seeds.length === 0) {
  console.error('Usage: node crawler.js <seed_url> [--depth=2] [--concurrency=3]');
  process.exit(1);
}

await crawl(seeds);
console.log(`Crawl finished. Saved ${results.length} pages to ${output}`);
