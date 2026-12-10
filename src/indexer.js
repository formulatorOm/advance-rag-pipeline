import fs from "node:fs/promises";
import crypto from "node:crypto";
import { PDFParse } from "pdf-parse";
import { config } from "./config.js";
import { qdrant, ensureCollection } from "./qdrant.js";
import { embedTexts } from "./openai.js";

async function readPdfText(filePath) {
    const buffer = await fs.readFile(filePath);
    const parser = new PDFParse({ data: buffer });
    try {
        const data = await parser.getText();
        return data.text;
    } finally {
        await parser.destroy();
    }
}

export function chunkText(text, chunkSize = config.chunking.chunkSize, overlap = config.chunking.chunkOverlap) {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return [];


    const chunks = [];
    let start = 0;
    while (start < clean.length) {
        let end = Math.min(start + chunkSize, clean.length);

        //Try to end on a space so we dont cut the Words in Half 

        if (end < clean.length) {
            const lastspace = clean.lastIndexOf(" ", end);
            if (lastspace > start) end = lastspace;

        }
        const chunk = clean.slice(start, end).trim();
        if (chunk) chunks.push(chunk);

        if (end >= clean.length) break;
        start = Math.max(end - overlap, start + 1);

    }
    return chunks;

}

export async function indexPdf({ filePath, originalName }) {
    const collection = await ensureCollection();
    const text = await readPdfText(filePath);
    const chunks = chunkText(text);

    if(chunks.length === 0){
        return {chunks : 0 , message : "No extractable text found in pdf"}
    }

    const vectors = await embedTexts(chunks);

    const points = chunks.map((chunk , i) =>({
        id : crypto.randomUUID(),
        vector: vectors[i],
        payload: {
            text : chunk,
            source : originalName,
            filePath,
            chunkIndex : i
        }

    }));
    await qdrant.upsert(collection, { wait: true, points });
    return { chunks: chunks.length, collection };
}
