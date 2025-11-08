#!/usr/bin/env node

import fs from "fs";
import fetch from "node-fetch";
import path from "path";

const resultsPath = path.resolve(process.cwd(), "crawl-results.json");
const outputPath = path.resolve(process.cwd(), "blog-check-results.json");

if (!fs.existsSync(resultsPath)) {
  console.error("crawl-results.json not found");
  process.exit(1);
}

const crawlData = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
const domainAnswers = crawlData.domainAnswers || {};
const results = [];

async function checkBlog(domain) {
  const url = `https://${domain}/blog`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "User-Agent": "IndieWebBlogChecker/1.0" }
    });

    clearTimeout(timeout);

    return {
      domain,
      url,
      status: res.status,
      ok: res.ok,
      found: res.ok && res.status === 200
    };
  } catch (e) {
    clearTimeout(timeout);
    return {
      domain,
      url,
      status: "error",
      found: false,
      error: e.message
    };
  }
}

(async () => {
  const domainsToCheck = Object.entries(domainAnswers)
    .filter(([_, allowed]) => allowed)
    .map(([domain]) => domain);

  console.log(`Checking /blog endpoints for ${domainsToCheck.length} domains...`);

  for (const domain of domainsToCheck) {
    console.log(`Checking: ${domain}`);
    const result = await checkBlog(domain);
    console.log(`  → ${result.found ? "FOUND" : "NOT FOUND"} (${result.status})`);
    results.push(result);
  }

  fs.writeFileSync(outputPath, JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
  console.log(`Done. Saved to ${outputPath}`);
})();
