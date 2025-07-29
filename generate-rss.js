const fs = require('fs');
const path = require('path');
const RSS = require('rss');

// List your blog posts here with metadata
const posts = [
  {
    title: "Unconventional Choices: common things I skip",
    description: "A list of things I’ve chosen not to do, as an experiment in living differently.",
    url: "https://thecaptain.dev/don't.html",
    date: "2024-07-14"
  }
];

const feed = new RSS({
  title: "thecaptain.dev Blog",
  description: "Personal blog of The Captain",
  feed_url: "https://thecaptain.dev/rss.xml",
  site_url: "https://thecaptain.dev",
  language: "en",
  pubDate: new Date().toUTCString(),
});

posts.forEach(post => {
  feed.item({
    title: post.title,
    description: post.description,
    url: post.url,
    date: post.date,
  });
});

fs.writeFileSync(path.join(__dirname, 'rss.xml'), feed.xml({ indent: true }));
console.log('RSS feed generated as rss.xml');