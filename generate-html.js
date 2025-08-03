const fs = require('fs');
const path = require('path');
const marked = require('marked');

// Directory containing markdown files
const inputDir = path.join(__dirname, 'markdown');
const outputDir = path.join(__dirname, 'html');

// Ensure output directory exists
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir);
}

// Convert all .md files in inputDir to .html in outputDir
fs.readdirSync(inputDir).forEach(file => {
  if (file.endsWith('.md')) {
    const mdPath = path.join(inputDir, file);
    const htmlPath = path.join(outputDir, file.replace(/\.md$/, '.html'));
    const markdown = fs.readFileSync(mdPath, 'utf8');
    const html = marked.parse(markdown);
    fs.writeFileSync(htmlPath, html, 'utf8');
    console.log(`Converted ${file} -> ${path.basename(htmlPath)}`);
  }
});