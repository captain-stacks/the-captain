const fs = require('fs');
const path = require('path');
const RSS = require('rss');

// List your blog posts here with metadata and file path
const posts = [
  {
    title: "Unconventional Choices: common things I skip",
    file: "don't.html",
    url: "https://thecaptain.dev/don't.html",
    date: "2024-07-14"
  }
];

// Create RSS feed
const feed = new RSS({
  title: "thecaptain.dev Blog",
  description: "Personal blog of The Captain",
  feed_url: "https://thecaptain.dev/rss.xml",
  site_url: "https://thecaptain.dev",
  language: "en",
  pubDate: new Date().toUTCString(),
});

// Add each post with full HTML content
posts.forEach(post => {
  const filePath = path.join(__dirname, post.file);
  let fullContent = '';
  // Read the post file synchronously
  try {
    fullContent = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    console.error(`Error reading file ${filePath}:`, err);
    return;
  }

  // Add post to feed
  feed.item({
    title: post.title,
    description: fullContent,
    url: post.url,
    guid: post.url,
    date: post.date,
  });
});

// Write the RSS feed to a file
const xml = feed.xml({ indent: true });
const outputPath = path.join(__dirname, 'rss.xml');
fs.writeFileSync(outputPath, xml, 'utf8');
console.log(`RSS feed written to ${outputPath}`);