require('dotenv').config();
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const mammoth = require('mammoth');
const officeParser = require('officeparser');
const { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } = require("@google/generative-ai");

const app = express();
if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads');
  }
const PORT = 5000;

app.use(cors());
app.use(express.json());

const upload = multer({ dest: 'uploads/' });

// --- CONFIGURATION ---
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const model = genAI.getGenerativeModel({ 
    model: "gemini-flash-latest", 
    generationConfig: { 
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
        temperature: 0.2
    },
    safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
    ]
});

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// --- HELPER: ROBUST JSON PARSER (FIXES THE BUG) ---
const cleanAndParseJSON = (jsonString) => {
    // 1. Remove Markdown code blocks (e.g., ```json ... ```)
    let cleanStr = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
  
    try {
      // Attempt 1: Try parsing normally
      return JSON.parse(cleanStr);
    } catch (e) {
      console.warn("Initial JSON parse failed. Attempting to fix escaped characters...");
      
      // 2. Fix common "Bad escaped character" issues
      // This looks for backslashes (\) that are NOT valid escapes and doubles them (\\)
      // It allows valid escapes like \n, \t, \", \\, but turns \alpha into \\alpha
      cleanStr = cleanStr.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
  
      try {
        return JSON.parse(cleanStr);
      } catch (e2) {
        console.error("Critical JSON Parse Error:", e2.message);
        // Throwing error here so the main loop catches it
        throw new Error("The AI generated invalid content that could not be read.");
      }
    }
  };

// --- HELPER: RETRY LOGIC ---
const generateContentWithRetry = async (promptParts, retries = 3) => {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const result = await model.generateContent(promptParts);
            return result;
        } catch (error) {
            if (error.message.includes("429") || error.message.includes("503")) {
                console.log(`⚠️ Rate Limit Hit! Waiting 20 seconds before retry ${attempt}...`);
                await sleep(20000); 
            } else {
                throw error;
            }
        }
    }
    throw new Error("Failed after maximum retries due to rate limits.");
};

// --- HELPER: ROBUST LOCAL TEXT EXTRACTION ---
const extractTextLocal = async (file) => {
    const filePath = file.path;
    const originalName = file.originalname.toLowerCase();
    let extractedText = "";

    try {
        console.log(`   --> Extracting text from: ${originalName}`);

        if (originalName.endsWith('.docx')) {
            const result = await mammoth.extractRawText({ path: filePath });
            extractedText = result.value;
        } 
        else if (originalName.endsWith('.txt')) {
            extractedText = fs.readFileSync(filePath, 'utf8');
        } 
        else if (originalName.endsWith('.pptx')) {
            extractedText = await new Promise((resolve, reject) => {
                officeParser.parseOffice(filePath, (data, err) => {
                    if (err) {
                        console.warn("      [Warning] PPTX parse warning:", err);
                        resolve(""); 
                    } else {
                        resolve(data);
                    }
                });
            });
        }
        
        extractedText = extractedText.trim();
        console.log(`   --> Found ${extractedText.length} characters.`);
        return extractedText;

    } catch (err) {
        console.error("   --> Extraction Fatal Error:", err.message);
        return ""; 
    }
};

// --- API ENDPOINT ---
app.post('/api/process', upload.array('files'), async (req, res) => {
    try {
        const results = [];
        
        for (let i = 0; i < req.files.length; i++) {
            const file = req.files[i];
            const fileName = file.originalname.toLowerCase();
            console.log(`\nProcessing File ${i + 1}/${req.files.length}: ${file.originalname}`);

            try {
                let promptParts = [];
                // UPDATED SYSTEM PROMPT TO REDUCE ERRORS
                const systemInstruction = `
                    You are an expert academic tutor. 
                    Analyze the document text provided below.
                    
                    IMPORTANT: The text may be extracted from a file containing images. 
                    Focus ONLY on the available text content. 
                    If the text is sparse (e.g. just headers), do your best to summarize the core topic based on those keywords.
                    
                    STRICT FORMATTING RULES:
                    1. Output compliant JSON matching the schema below.
                    2. If using LaTeX math (like \\alpha or \\frac), you MUST double-escape backslashes (e.g. use \\\\alpha, \\\\frac).
                    3. Do not output markdown code blocks. Just the raw JSON.
                    
                    Schema:
                    {
                      "summary": "Detailed summary (approx 200 words)",
                      "key_points": ["Point 1", "Point 2", "Point 3", "Point 4", "Point 5"],
                      "flashcards": [
                        { "question": "Question text", "answer": "Answer text" }
                      ]
                    }
                `;

                // --- PATH A: PDF (Vision) ---
                if (fileName.endsWith('.pdf')) {
                    const fileData = fs.readFileSync(file.path).toString("base64");
                    promptParts = [
                        systemInstruction, 
                        { inlineData: { data: fileData, mimeType: "application/pdf" } }
                    ];
                } 
                // --- PATH B: DOCX / PPTX (Text Only) ---
                else {
                    let text = await extractTextLocal(file);
                    
                    // Relaxed Check: Accept even small amounts of text (10 chars)
                    if (!text || text.length < 10) {
                        throw new Error("No readable text found. This file is likely 100% images. Please convert to PDF.");
                    }

                    promptParts = [
                        systemInstruction, 
                        `Document Text: "${text.substring(0, 30000).replace(/"/g, "'")}"`
                    ];
                }

                const result = await generateContentWithRetry(promptParts);
                const response = await result.response;
                
                // ✅ FIXED: Use the robust parser instead of simple JSON.parse
                let aiData;
                try {
                    const rawText = response.text();
                    aiData = cleanAndParseJSON(rawText); 
                } catch (parseError) {
                    throw new Error("Failed to parse AI response. It may contain complex math symbols that broke the JSON format.");
                }

                results.push({
                    fileName: file.originalname,
                    summary: aiData.summary,
                    key_points: aiData.key_points || [],
                    flashcards: aiData.flashcards || []
                });
                console.log(`✅ Success: ${file.originalname}`);

            } catch (fileError) {
                console.error(`❌ FAILED ${file.originalname}:`, fileError.message);
                results.push({
                    fileName: file.originalname,
                    error: fileError.message
                });
            }

            if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        }

        res.json({ results });
    } catch (serverError) {
        console.error("Server Error:", serverError);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));