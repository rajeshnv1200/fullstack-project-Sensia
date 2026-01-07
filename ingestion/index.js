const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs-extra");
const csv = require("csv-parser");
const { Parser } = require("json2csv");
const axios = require("axios");
const path = require("path");

const app = express();
app.use(cors());

// Multer setup for file upload
const upload = multer({ dest: "uploads/" });

// Ensure output folder exists
const outputDir = "output";
fs.ensureDirSync(outputDir);

// Test endpoint
app.get("/", (req, res) => res.send("Node server running"));

// Helper: Detect delimiter by checking first line
function detectDelimiter(filePath) {
  const firstLine = fs.readFileSync(filePath, "utf8").split("\n")[0];
  if (firstLine.includes(";")) return ";";
  return ","; // default comma
}

// Upload CSV route
app.post("/upload", upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  const results = [];
  const seen = new Set();

  const delimiter = detectDelimiter(req.file.path);
  console.log("Detected delimiter:", delimiter);

  fs.createReadStream(req.file.path)
    .pipe(csv({ separator: delimiter }))
    .on("data", (row) => {
        console.log("Row read:", row);  // Debugging line
      // Normalize headers to lowercase
      const normalizedRow = {};
      for (let key in row) {
        const newKey = key.trim().toLowerCase();
        normalizedRow[newKey] = row[key] ? row[key].trim() : "";
      }

      const name = normalizedRow.name;
      const email = normalizedRow.email;
      const country = normalizedRow.country;

      // Skip invalid rows
      if (!name || !email || !country) {
        console.warn("Skipping invalid row:", row);
        return;
      }

      // Deduplicate
      const key = `${name}-${email}-${country}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ name, email, country });
      }
    })
    .on("end", async () => {
      try {
        // Send each record to Django API
        for (const record of results) {
          await axios.post("http://127.0.0.1:8000/api/records/", record);
        }

        // Generate master CSV
        const parser = new Parser({ fields: ["name", "email", "country"] });
        const masterCsv = parser.parse(results);
        fs.writeFileSync(path.join(outputDir, "master.csv"), masterCsv);

        // Generate country-wise CSVs
        const countries = {};
        results.forEach((r) => {
          if (!countries[r.country]) countries[r.country] = [];
          countries[r.country].push(r);
        });

        for (const country in countries) {
          const csvData = parser.parse(countries[country]);
          fs.writeFileSync(path.join(outputDir, `${country}.csv`), csvData);
        }

        res.json({ message: "CSV processed successfully", count: results.length });
      } catch (err) {
        console.error(err.response?.data || err);
        res.status(500).json({ error: "Error sending data to Django" });
      }
    });
});

// Start Node server
app.listen(5000, () => console.log("Node server running on port 5000"));
