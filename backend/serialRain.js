import { SerialPort } from 'serialport'
import { ReadlineParser } from '@serialport/parser-readline'
import axios from 'axios'

const port = new SerialPort({ path: 'COM3', baudRate: 115200 })
const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }))

const INGEST_URL = 'http://localhost:3001/api/sensors'
const API_KEY = 'R3Fk19r6msgHcNyfrANNE57ox560iIwZVUUC7MHmdg8'

console.log("Listening ESP32 on COM3...")

parser.on('data', async (line) => {

  const txt = line.trim()
  if (!txt) return

  console.log('ESP32:', txt)

  // تجاهل أي سطر موش JSON
  if (!txt.startsWith("{")) {
    console.log("Skipped (not JSON)")
    return
  }

  try {

    const data = JSON.parse(txt)

    const res = await axios.post(
      INGEST_URL,
      data,
      {
        headers: {
          'x-api-key': API_KEY,
          'Content-Type': 'application/json'
        }
      }
    )

    console.log('POST OK:', res.status)

  } catch (err) {

    if (err.response) {
      console.log("Server error:", err.response.status, err.response.data)
    } else {
      console.log("Parse/Network error:", err.message)
    }

  }

})