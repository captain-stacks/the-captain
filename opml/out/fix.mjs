// fix-html-from-rss.mjs
// Usage: node fix-html-from-rss.mjs ./output-folder

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.argv.length < 3) {
  console.error("Usage: node fix-html-from-rss.mjs ./output-folder");
  process.exit(1);
}

const folder = process.argv[2];

function getAllMarkdownFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getAllMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(fullPath);
    }
  }
  return files;
}

function extractRootUrl(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return "";
  }
}

function updateFile(filePath) {
  const content = fs.readFileSync(filePath, "utf8");

  const htmlMatch = content.match(/html:\s*(.*)/);
  const rssMatch = content.match(/rss:\s*(.*)/);

  if (!rssMatch) return;

  const rssUrl = rssMatch[1].trim();
  const root = extractRootUrl(rssUrl);
  if (!root) return;

  let newContent = content;

  if (!htmlMatch || !htmlMatch[1].trim()) {
    // Add html if missing
    newContent = content.replace(/rss:/, `html: ${root}\nrss:`);
  } else if (htmlMatch[1].trim() === "") {
    // Replace empty html
    newContent = content.replace(/html:\s*.*\n/, `html: ${root}\n`);
  }

  if (newContent !== content) {
    fs.writeFileSync(filePath, newContent, "utf8");
    console.log(`Updated ${filePath}`);
  }
}

const files = getAllMarkdownFiles(folder);
for (const f of files) updateFile(f);

console.log(`Done. Processed ${files.length} files.`);
