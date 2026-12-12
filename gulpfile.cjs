// Post-build: inline the hashed dist/assets/*.js + *.css directly into
// dist/index.html's <head>, producing a single self-contained build/index.html
// for the NetSuite Suitelet to serve. See frontend instructions.md §5.
const fs = require("fs/promises");
const path = require("path");
const cheerio = require("cheerio");

const DIST_DIR = path.join(__dirname, "dist");
const BUILD_DIR = path.join(__dirname, "build");

async function inlineSingleFile() {
  const html = await fs.readFile(path.join(DIST_DIR, "index.html"), "utf8");
  const $ = cheerio.load(html, { xml: false });

  const scriptTags = $('script[src]').toArray();
  for (const el of scriptTags) {
    const src = $(el).attr("src");
    if (!src) continue;
    const filePath = path.join(DIST_DIR, src.replace(/^\//, ""));
    const content = await fs.readFile(filePath, "utf8");
    $(el).removeAttr("src");
    $(el).text(content);
  }

  const linkTags = $('link[rel="stylesheet"]').toArray();
  for (const el of linkTags) {
    const href = $(el).attr("href");
    if (!href) continue;
    const filePath = path.join(DIST_DIR, href.replace(/^\//, ""));
    const content = await fs.readFile(filePath, "utf8");
    $(el).replaceWith(`<style>${content}</style>`);
  }

  await fs.mkdir(BUILD_DIR, { recursive: true });
  await fs.writeFile(path.join(BUILD_DIR, "index.html"), $.html(), "utf8");
  console.log(`[gulp] wrote single-file build to ${path.join(BUILD_DIR, "index.html")}`);
}

exports.default = inlineSingleFile;
