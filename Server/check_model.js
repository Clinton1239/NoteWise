// check_models.js
require('dotenv').config();
const axios = require('axios');

const API_KEY = process.env.GEMINI_API_KEY;

async function getAvailableModels() {
  if (!API_KEY) {
    console.error("❌ No API Key found in .env file!");
    return;
  }

  try {
    console.log("🔍 Checking available Gemini models...");
    const response = await axios.get(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${API_KEY}`
    );

    const models = response.data.models;
    console.log("\n✅ AVAILABLE MODELS:");
    models.forEach(model => {
        // Only show models that generate content
        if (model.supportedGenerationMethods.includes("generateContent")) {
            console.log(`- ${model.name.replace("models/", "")}`);
        }
    });

  } catch (error) {
    console.error("❌ Error fetching models:", error.response ? error.response.data : error.message);
  }
}

getAvailableModels();