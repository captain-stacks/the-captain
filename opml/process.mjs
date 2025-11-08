// opml-to-md.mjs
// Usage: node opml-to-md.mjs input.opml output-folder

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parseString } from "xml2js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.argv.length < 4) {
  console.error("Usage: node opml-to-md.mjs input.opml output-folder");
  process.exit(1);
}

const inputFile = process.argv[2];
const outputFolder = process.argv[3];

if (!fs.existsSync(outputFolder)) {
  fs.mkdirSync(outputFolder, { recursive: true });
}

fs.readFile(inputFile, "utf8", (err, data) => {
  if (err) throw err;

  parseString(data, { explicitArray: false }, (err, result) => {
    if (err) throw err;

    function processOutlines(outlines) {
      if (!outlines) return;

      if (!Array.isArray(outlines)) outlines = [outlines];

      for (const o of outlines) {
        if (o.$) {
          const html = o.$.htmlUrl || o.$.xmlUrl || "";
          const rss = o.$.xmlUrl || "";
          const title = o.$.text || o.$.title || "untitled";

          if (rss || html) {
            const safeTitle = title.replace(/[<>:"/\\|?*]/g, "_");
            const filename = path.join(outputFolder, `${safeTitle}.md`);
            const content = `---\nhtml: ${html}\nrss: ${rss}\n---\n`;
            fs.writeFileSync(filename, content, "utf8");
            console.log(`Created ${filename}`);
          }
        }

        if (o.outline) {
          processOutlines(o.outline);
        }
      }
    }

    processOutlines(result.opml.body.outline);
  });
});
