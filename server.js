// SaveClip backend server
// -------------------------------------------------------------
// Παίρνει ένα Instagram link από τη σελίδα, βγάζει τον κωδικό του post,
// ρωτάει το API (Instagram Scraper Stable API στο RapidAPI) και
// επιστρέφει τα media (φωτογραφία/βίντεο/reel) στη σελίδα.
//
// Δεν χρειάζεται να καταλαβαίνεις τον κώδικα. Ακολούθησε το README.md.
// -------------------------------------------------------------

const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// Σερβίρει τη σελίδα SaveClip. Ψάχνει το index.html είτε στη ρίζα
// είτε μέσα σε φάκελο public — όπου κι αν βρίσκεται.
const fs = require('fs');
app.get('/', (req, res) => {
  const rootFile = path.join(__dirname, 'index.html');
  const publicFile = path.join(__dirname, 'public', 'index.html');
  res.sendFile(fs.existsSync(rootFile) ? rootFile : publicFile);
});

const PORT = process.env.PORT || 3000;

// Τα στοιχεία της υπηρεσίας API τα βάζεις στο αρχείο .env (ή στις
// ρυθμίσεις του hosting). Έχουν ήδη συμπληρωθεί οι σωστές default τιμές
// για το "Instagram Scraper Stable API" — εσύ βάζεις μόνο το API_KEY.
const API_URL  = process.env.API_URL  || 'https://instagram-scraper-stable-api.p.rapidapi.com/get_media_data_v2.php';
const API_HOST = process.env.API_HOST || 'instagram-scraper-stable-api.p.rapidapi.com';
const API_KEY  = process.env.API_KEY;

app.post('/api/fetch', async (req, res) => {
  const link = (req.body && req.body.url || '').trim();

  if (!/^https?:\/\/(www\.)?instagram\.com\/.+/i.test(link)) {
    return res.status(400).json({ error: 'Δώσε ένα έγκυρο Instagram link.' });
  }
  if (!API_KEY) {
    return res.status(500).json({
      error: 'Ο server δεν έχει κλειδί API ακόμα. Βάλε το API_KEY στο .env (δες το README).'
    });
  }

  // Βγάζουμε τον κωδικό (shortcode) από το link, π.χ.
  // instagram.com/p/DLUWkieNc0u/  ->  DLUWkieNc0u
  const code = extractShortcode(link);
  if (!code) {
    return res.status(400).json({ error: 'Δεν βρήκα κωδικό post μέσα στο link. Βεβαιώσου ότι είναι σύνδεσμος σε post, reel ή tv.' });
  }

  try {
    const target = `${API_URL}?media_code=${encodeURIComponent(code)}`;
    const r = await fetch(target, {
      method: 'GET',
      headers: {
        'x-rapidapi-key': API_KEY,
        'x-rapidapi-host': API_HOST
      }
    });

    if (!r.ok) {
      const body = await r.text().catch(() => '');
      console.error('Upstream error', r.status, body.slice(0, 300));
      return res.status(502).json({
        error: 'Σφάλμα από το API (' + r.status + '): ' + body.slice(0, 200)
      });
    }

    const data = await r.json();
    const items = normalize(data);

    if (!items.length) {
      return res.status(404).json({ error: 'Δεν βρέθηκε media. Ίσως είναι private ή stories που έληξαν.' });
    }
    res.json({ items });

  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Κάτι πήγε στραβά στον server.' });
  }
});

// Βγάζει τον κωδικό του post από ένα Instagram link.
function extractShortcode(link) {
  const m = link.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

// Διαβάζει την απάντηση του API και βγάζει τα media links (φωτο/βίντεο),
// συμπεριλαμβανομένων των carousel (πολλές εικόνες σε ένα post).
function normalize(data) {
  const out = [];

  const addNode = (node) => {
    if (!node) return;
    if (node.is_video && node.video_url) {
      out.push({ url: node.video_url, type: 'video' });
    } else {
      // καλύτερη ανάλυση από display_resources, αλλιώς display_url
      const best = pickBestImage(node.display_resources) || node.display_url || node.thumbnail_src;
      if (best) out.push({ url: best, type: 'image' });
    }
  };

  // Carousel: πολλά παιδιά
  const children = data?.edge_sidecar_to_children?.edges;
  if (Array.isArray(children) && children.length) {
    children.forEach(e => addNode(e.node));
  } else {
    addNode(data);
  }

  // αφαίρεση διπλών
  const seen = new Set();
  return out.filter(i => i.url && (seen.has(i.url) ? false : seen.add(i.url)));
}

// Από τη λίστα display_resources διαλέγει τη μεγαλύτερη ανάλυση.
function pickBestImage(resources) {
  if (!Array.isArray(resources) || !resources.length) return null;
  let best = resources[0];
  for (const r of resources) {
    if ((r.config_width || 0) > (best.config_width || 0)) best = r;
  }
  return best.src || null;
}

app.listen(PORT, () => {
  console.log(`\n✅ SaveClip server τρέχει!`);
  console.log(`   Άνοιξε στον browser: http://localhost:${PORT}\n`);
});
