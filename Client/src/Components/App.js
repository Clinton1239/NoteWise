import React, { useState, useEffect } from "react";
import axios from "axios";
import { Dropzone, FileMosaic } from "@files-ui/react";
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import "../styles.css";

export default function App() {
  const text = "Welcome to NoteWise";
  
  // --- CONFIG ---
  const speed = 80;     // Typing speed (ms)
  const pause = 5000;   // Wait 5 seconds before restarting
  
  const ALLOWED_TYPES = [".pdf", ".txt", ".docx", ".pptx", ".jpg", ".jpeg", ".png"];
  const MAX_FILES = 5;
  const MAX_SIZE = 5 * 1024 * 1024; // 5MB

  // --- STATE ---
  const [view, setView] = useState("upload");
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const [aiResults, setAiResults] = useState([]);
  const [loading, setLoading] = useState(false);

  // --- HANDLERS ---
  const updateFiles = (incomingFiles) => {
    if (incomingFiles.length > MAX_FILES) {
      setError(`Maximum of ${MAX_FILES} files already reached.`);
      return;
    }
    setError("");
    setFiles(incomingFiles);
  };

  const removeFile = (id) => {
    setFiles((prev) => prev.filter((file) => file.id !== id));
  };

  const handleProcess = async () => {
    if (files.length === 0) return;
    setLoading(true);
    setAiResults([]);
    setError("");

    const formData = new FormData();
    files.forEach((fileWrapper) => {
      formData.append("files", fileWrapper.file);
    });

    try {
      const res = await axios.post("https://notewise-gqsf.onrender.com/api/process", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setAiResults(res.data.results);
      setFiles([]); 
      setView("results"); 
    } catch (err) {
      console.error(err);
      if (err.response && err.response.status === 429) {
        setError("AI Usage Limit Exceeded. Please try again in a minute.");
      } else {
        setError("Failed to connect to the server.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoBack = () => {
    setView("upload");
    setAiResults([]);
  };

  // --- TYPEWRITER EFFECT ---
  const [displayedText, setDisplayedText] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let timeout;
    if (index < text.length) {
      // Typing phase
      timeout = setTimeout(() => {
        setDisplayedText((prev) => prev + text[index]);
        setIndex((prev) => prev + 1);
      }, speed);
    } else {
      // Pausing phase
      timeout = setTimeout(() => {
        setDisplayedText("");
        setIndex(0);
      }, pause);
    }
    return () => clearTimeout(timeout);
  }, [index, text, speed, pause]);

  // ==========================================
  // VIEW: UPLOAD SCREEN
  // ==========================================
  if (view === "upload") {
    return (
      <div className="App">
        <h1 className="typewriter">{displayedText}<span className="cursor">|</span></h1>
        <p className="subtitle">Upload documents. Get summaries, key points & flashcards.</p>

        {/* --- DROPZONE --- */}
        <Dropzone
          onChange={updateFiles}
          value={files}
          maxFileSize={MAX_SIZE}
          maxFiles={MAX_FILES}
          onError={(err) => setError(err.message)}
          accept={ALLOWED_TYPES.join(",")} 
          className="custom-dropzone"
          showFileTypeInfo={false}
          header={false}
          footer={false}
          label={undefined}
        >
          {/* 1. TEXT (Always stays visible) */}
          <div style={{ pointerEvents: 'none', marginBottom: files.length > 0 ? '10px' : '0' }}> 
            <p className="dropzone-title">Click or Drag files here</p>
            <p className="dropzone-subtitle">
               PDF, DOCX, PPTX, Images (Max 5MB)
            </p>
          </div>

          {/* 2. FILES GRID (Shows inside box, minimized) */}
          {files.length > 0 && (
            <div className="inner-file-grid">
              {files.map((file) => (
                <FileMosaic 
                  key={file.id} 
                  {...file} 
                  preview 
                  onDelete={() => removeFile(file.id)}
                  info={true} 
                />
              ))}
            </div>
          )}
        </Dropzone>

        {error && <p className="dropzone-error">{error}</p>}

        {/* ANALYZE BUTTON */}
        {files.length > 0 && (
          <button 
            onClick={handleProcess} 
            disabled={loading}
            className="btn-primary"
            style={{marginTop: "25px"}}
          >
            {loading ? "Analyzing..." : "Generate Notes & Flashcards"}
          </button>
        )}
      </div>
    );
  }

  // ==========================================
  // VIEW: RESULTS SCREEN
  // ==========================================
  return (
    <div className="App">
      <div className="results-container">
        <button onClick={handleGoBack} className="btn-secondary" style={{marginBottom: "20px"}}>
           ← Upload Another File
        </button>

        {aiResults.map((result, idx) => (
          <div key={idx} className="result-card">
            <h2 style={{ borderBottom: "2px solid #007BFF", paddingBottom: "10px", marginTop:0 }}>
              📄 {result.fileName}
            </h2>
            
            {result.error ? (
                <div style={{ color: "#d9534f", background: "#fdf7f7", padding: "15px", borderRadius: "8px" }}>
                  <strong>⚠️ Analysis Failed:</strong> {result.error}
                </div>
            ) : (
                <>
                    {/* Summary */}
                    <h3 style={{ color: "#007BFF", marginTop: "20px" }}>📝 Executive Summary</h3>
                    <div style={{ lineHeight: "1.7", color: "#444" }}>
                        <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                            {result.summary}
                        </ReactMarkdown>
                    </div>

                    {/* Key Points */}
                    {result.key_points && (
                      <>
                        <h3 style={{ color: "#007BFF", marginTop: "30px" }}>🔑 Key Takeaways</h3>
                        <ul style={{ background: "#f8f9fa", padding: "20px 40px", borderRadius: "8px" }}>
                          {result.key_points.map((point, i) => (
                            <li key={i} style={{ marginBottom: "10px" }}>
                                <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} components={{p: ({node, ...props}) => <span {...props}/>}}>
                                    {point}
                                </ReactMarkdown>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    
                    {/* Flashcards */}
                    {result.flashcards && (
                      <>
                        <h3 style={{ color: "#007BFF", marginTop: "30px" }}>🧠 Flashcards</h3>
                        <div className="flashcards-grid">
                            {result.flashcards.map((card, i) => (
                                <div key={i} className="flashcard-item">
                                    <div style={{ fontWeight: "bold", color: "#333", marginBottom: "10px" }}>
                                        <span style={{color: "#007BFF"}}>Q: </span>
                                        <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} components={{p: ({node, ...props}) => <span {...props}/>}}>
                                            {card.question}
                                        </ReactMarkdown>
                                    </div>
                                    <div style={{ color: "#555" }}>
                                        <strong>A: </strong>
                                        <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} components={{p: ({node, ...props}) => <span {...props}/>}}>
                                            {card.answer}
                                        </ReactMarkdown>
                                    </div>
                                </div>
                            ))}
                        </div>
                      </>
                    )}
                </>
            )}
          </div>
        ))}
        
        <button onClick={handleGoBack} className="btn-secondary" style={{marginTop:"30px"}}>
           ← Start Over
        </button>
      </div>
    </div>
  );
}