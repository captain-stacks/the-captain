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
  },
  {
    title: "The Captain's Guide to the Galaxy",
    file: "guide-to-galaxy.html",
    url: "https://thecaptain.dev/guide-to-galaxy.html",
    date: "2024-07-01"
  },
  {
    title: "Navigating the Seas of JavaScript",
    file: "navigating-javascript.html",
    url: "https://thecaptain.dev/navigating-javascript.html",
    date: "2024-06-20"
  },
  {
    title: "A Day in the Life of a Software Captain",
    file: "day-in-life.html",
    url: "https://thecaptain.dev/day-in-life.html",
    date: "2024-05-15"
  },
  {
    title: "Building Resilient Applications with Node.js",
    file: "resilient-applications.html",
    url: "https://thecaptain.dev/resilient-applications.html",
    date: "2024-04-10"
  },
  { title: "Exploring the Depths of React",
    file: "exploring-react.html",
    url: "https://thecaptain.dev/exploring-react.html",
    date: "2024-03-05"
  },
  { title: "Setting Sail with TypeScript",
    file: "setting-sail-typescript.html",
    url: "https://thecaptain.dev/setting-sail-typescript.html",
    date: "2024-02-20"
  },
  { title: "Anchors Aweigh: A Beginner's Guide to Web Development",
    file: "beginners-guide-web-dev.html",
    url: "https://thecaptain.dev/beginners-guide-web-dev.html",
    date: "2024-01-10"
  },
  { title: "The Captain's Log: Reflections on Software Development",
    file: "captains-log.html",
    url: "https://thecaptain.dev/captains-log.html",
    date: "2023-12-01"
  },
  { title: "Navigating the Waters of Agile Methodology",
    file: "navigating-agile.html",
    url: "https://thecaptain.dev/navigating-agile.html",
    date: "2023-11-15"
  },
];

// Create RSS feed
const feed = new RSS({
  title: "The Captain's Blog",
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