const axios = require("axios");
const cheerio = require("cheerio");
const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const puppeteer = require("puppeteer");

const TEMPLATES_DIR = path.join(process.cwd(), "templates");
const TEMP_DIR = "/tmp"; // Vercel support only /tmp for writing

if (!fs.existsSync(TEMP_DIR) && TEMP_DIR !== "/tmp") {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

const NAME_SIZE = 40;
const TOPIC_SIZE = 28;
const DATE_SIZE = 37;

const NAME_COLOR = "#4a0080";
const TOPIC_COLOR = "#4a0080";
const DATE_COLOR = "#333333";

const COUNTRIES = [
  { label: "🇨🇦 Canada", file: "Canada certificate.pdf", dateX: 1492, dateY: 980, topicY: 680 },
  { label: "🇩🇰 Denmark", file: "Denmark certificate.pdf", dateX: 560, dateY: 1040 },
  { label: "🏴 England", file: "England certificate.pdf", dateX: 770, dateY: 980, topicY: 680 },
  { label: "🇫🇷 France", file: "France certificate.pdf", dateX: 560, dateY: 1040 },
  { label: "🇮🇹 Italy", file: "Italy certificate.pdf", dateX: 560, dateY: 1040 },
  { label: "🇷🇺 Russia", file: "Russia certificate.pdf", dateX: 560, dateY: 1040 },
  { label: "🇹🇷 Turkey", file: "Turkey certificate.pdf", dateX: 560, dateY: 1040 },
  { label: "🇺🇸 USA", file: "usa certificate.pdf", dateX: 560, dateY: 1040 },
];

let _browser = null;

async function getBrowser() {
  if (_browser && _browser.connected) return _browser;

  if (process.env.VERCEL) {
    const chromium = require("@sparticuz/chromium");
    const puppeteerCore = require("puppeteer-core");
    _browser = await puppeteerCore.launch({
      args: chromium.args,
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: chromium.headless,
    });
  } else {
    _browser = await puppeteer.launch({
      headless: "new",
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
      ],
    });
  }
  return _browser;
}

async function getArticleInfo(url) {
  try {
    const { data } = await axios.get(url, {
      timeout: 15000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
      },
    });

    const $ = cheerio.load(data);
    const authorsFromMeta = $('meta[name="citation_author"]')
      .map((i, el) => $(el).attr("content"))
      .get()
      .filter(Boolean)
      .map((a) => a.trim());

    let authors = authorsFromMeta;
    if (authors.length === 0) {
      const fallback =
        $('meta[name="author"]').first().attr("content") ||
        $('meta[property="article:author"]').first().attr("content") ||
        $(".author").first().text().trim() ||
        "Muallif noma'lum";
      authors = [fallback.trim()];
    }

    const title =
      $('meta[name="citation_title"]').first().attr("content") ||
      $('meta[property="og:title"]').first().attr("content") ||
      $('meta[name="title"]').first().attr("content") ||
      $("h1").first().text().trim() ||
      $("title").first().text().trim() ||
      "Mavzu noma'lum";

    return { authors, title: title.trim() };
  } catch (err) {
    console.error("getArticleInfo xato:", err.message);
    return null;
  }
}

function extractUrls(text) {
  const urlRegex = /https?:\/\/[^\s]+/g;
  return text.match(urlRegex) || [];
}

async function pdfToImageBuffer(pdfPath) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    const pdfBase64 = fs.readFileSync(pdfPath).toString("base64");
    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <style> * { margin: 0; padding: 0; } body { background: white; } </style>
          <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
        </head>
        <body>
          <canvas id="pdfCanvas"></canvas>
          <script>
            async function renderPDF() {
              const pdfData = atob('${pdfBase64}');
              const uint8Array = new Uint8Array(pdfData.length);
              for (let i = 0; i < pdfData.length; i++) uint8Array[i] = pdfData.charCodeAt(i);
              pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
              const pdf = await pdfjsLib.getDocument({ data: uint8Array }).promise;
              const page = await pdf.getPage(1);
              const viewport = page.getPageViewport ? page.getPageViewport({scale: 2.0}) : page.getViewport({ scale: 2.0 });
              const canvas = document.getElementById('pdfCanvas');
              canvas.width = viewport.width;
              canvas.height = viewport.height;
              const ctx = canvas.getContext('2d');
              await page.render({ canvasContext: ctx, viewport }).promise;
              window._renderDone = true;
            }
            renderPDF();
          </script>
        </body>
      </html>
    `);

    await page.waitForFunction(() => window._renderDone === true, { timeout: 30000 });
    const dimensions = await page.evaluate(() => {
      const canvas = document.getElementById("pdfCanvas");
      return { width: canvas.width, height: canvas.height };
    });

    await page.setViewport({ width: dimensions.width, height: dimensions.height });
    const screenshotBuffer = await page.screenshot({ type: "png" });
    return { buffer: screenshotBuffer, width: dimensions.width, height: dimensions.height };
  } finally {
    await page.close();
  }
}

async function overlayTextOnImage(imageBuffer, W, H, author, title, date, country) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    const imgBase64 = imageBuffer.toString("base64");
    const nameXpct = ((country.nameX || 843) / W) * 100;
    const nameYpct = ((country.nameY || 574) / H) * 100;
    const topicXpct = ((country.topicX || 843) / W) * 100;
    const topicYpct = ((country.topicY || 720) / H) * 100;
    const dateXpct = ((country.dateX || 560) / W) * 100;
    const resolvedDateY = country.file === "Russia certificate.pdf" ? (country.dateY || 1050) : (country.dateY || 1070);
    const dateYpct = (resolvedDateY / H) * 100;

    let displayTitle = title.length > 400 ? title.substring(0, 397) + '...' : title;
    let dynamicFontSize = TOPIC_SIZE;
    if (displayTitle.length > 300) dynamicFontSize = 18;
    else if (displayTitle.length > 200) dynamicFontSize = 20;
    else if (displayTitle.length > 100) dynamicFontSize = 24;

    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { width: ${W}px; height: ${H}px; overflow: hidden; position: relative; }
            .bg { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
            .text-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
            .name { position: absolute; left: ${nameXpct}%; top: ${nameYpct}%; transform: translateX(-50%); font-family: Arial, sans-serif; font-size: ${NAME_SIZE}px; font-weight: bold; font-style: italic; color: ${NAME_COLOR}; white-space: nowrap; }
            .topic { position: absolute; left: ${topicXpct}%; top: ${topicYpct}%; transform: translateX(-50%); font-family: Arial, sans-serif; font-size: ${dynamicFontSize}px; font-style: italic; color: ${TOPIC_COLOR}; max-width: 950px; width: 100%; text-align: center; line-height: 1.5; white-space: normal; word-wrap: break-word; overflow: hidden; }
            .date { position: absolute; left: ${dateXpct}%; top: ${dateYpct}%; transform: translateX(-50%); font-family: Arial, sans-serif; font-size: ${DATE_SIZE}px; color: ${DATE_COLOR}; white-space: nowrap; }
          </style>
        </head>
        <body>
          <img class="bg" src="data:image/png;base64,${imgBase64}" />
          <div class="text-layer">
            <div class="name">${author.toUpperCase()}</div>
            <div class="topic">${displayTitle}</div>
            <div class="date">${date}</div>
          </div>
        </body>
      </html>
    `);

    await page.setViewport({ width: W, height: H });
    return await page.screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}

async function generateCertificate(author, title, date, country) {
  try {
    const templatePath = path.join(TEMPLATES_DIR, country.file);
    const finalDate = date || new Date().toLocaleDateString("ru-RU");

    const { buffer: pdfImageBuffer, width: W, height: H } = await pdfToImageBuffer(templatePath);
    const finalImageBuffer = await overlayTextOnImage(pdfImageBuffer, W, H, author, title, finalDate, country);

    const pdfDoc = await PDFDocument.create();
    const pngImage = await pdfDoc.embedPng(finalImageBuffer);
    const page = pdfDoc.addPage([W, H]);
    page.drawImage(pngImage, { x: 0, y: 0, width: W, height: H });
    const pdfBytes = await pdfDoc.save();

    const safeName = author.replace(/[^a-zA-ZА-Яа-яЎўҚқҒғҲҳ0-9 ]/g, "").trim() || "certificate";
    const outPath = path.join(TEMP_DIR, `${safeName}_${Date.now()}.pdf`);
    fs.writeFileSync(outPath, pdfBytes);
    return { path: outPath, authorName: safeName };
  } catch (err) {
    console.error("generateCertificate xato:", err.message);
    return null;
  }
}

function deleteFile(filePath) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (err) {
    console.error("deleteFile xato:", err.message);
  }
}

module.exports = {
  getArticleInfo,
  generateCertificate,
  extractUrls,
  deleteFile,
  COUNTRIES,
};
