# Project Report: How Blockchain is Used for Shipment Tracking

This project is a high-fidelity simulation of a decentralized supply chain ledger. Below is a breakdown of how core blockchain mechanics are implemented in this application, making it a robust template for your academic submission.

---

## 1. Cryptographic Hashing (Data Integrity)
In a traditional database, data can be modified (edited, deleted) without leaving a trace. Blockchain solves this using **SHA-256 (Secure Hash Algorithm)**.
* **How it works here**: In [blockchain.js](file:///d:/Blockchain%20based%20shipment%20tracking/blockchain.js), every block's content (block index, timestamp, cargo records, previous block hash, and nonce) is compiled into a single string. The browser's native cryptography engine hashes this string to generate a unique 64-character hexadecimal fingerprint (the block hash).
* **Immutability (The Avalanche Effect)**: Because SHA-256 is a one-way cryptographic function, even the minor modification of a single letter or number in a transaction (e.g., changing humidity from `48%` to `84%`) will result in a completely different hash output.

---

## 2. Hash Pointer Chaining (Tamper Evidence)
A blockchain is not just a list of blocks; it is a **cryptographically linked list**.
* **How it works here**: Every block stores the hash of the block before it in a field called `previousHash`. 
  $$\text{Block Hash}_N = \text{SHA-256}(\text{Index}_N + \text{Data}_N + \text{PreviousHash}_{N-1} + \text{Nonce}_N)$$
* **Demonstrating Tampering**: The **Ledger Auditor** tab features a "Sandbox Tamper" mode. When you alter a past block's payload:
  1. The tampered block's hash changes immediately.
  2. The next block's `previousHash` field no longer matches the new hash.
  3. This breaks the link, causing a domino effect that invalidates the entire chain downstream.
  4. The application detects this mismatch instantly, highlighting the broken blocks in red and updating the nav status to **Compromised**. This visually explains the self-healing and auditable nature of blockchain.

---

## 3. Proof-of-Work Consensus (Mining Simulation)
To prevent nodes from writing arbitrary data to the ledger, blockchain networks require nodes to expend computational effort to add a new block. This is called **Proof-of-Work (PoW)**.
* **How it works here**: The blockchain's difficulty is set to `2`, meaning a valid block hash must begin with two leading zeroes (e.g. `00ab67...`). 
* **The Nonce Puzzle**: In `blockchain.js`, a variable named `nonce` (number used once) starts at `0`. The block keeps incrementing this nonce and re-hashing the block content until it finds a hash starting with `00`. 
* **Mining Animation**: When you click "Register" or "Log Check-In", the mining modal appears, showing the nonce spinning in real-time. This simulates the consensus delay of a real blockchain miner compiling block headers.

---

## 4. Smart Contracts (Self-Executing Custody Rules)
A smart contract is a self-executing script running directly on the blockchain nodes, ensuring all peers execute the same state transition rules.
* **How it works here**: We have provided the full code in [ShipmentTracking.sol](file:///d:/Blockchain%20based%20shipment%20tracking/ShipmentTracking.sol). 
* **Key Smart Contract Functions**:
  * `createShipment(...)`: Prevents duplicate tracking references and records the initial sender, receiver, and origin route metadata.
  * `updateStatus(...)`: Allows carriers to add status checkpoints, timestamps, and real-time environmental IoT data (temperature, humidity). It checks if a shipment is already marked as `DELIVERED`, blocking any unauthorized edits after delivery.
  * `getShipmentHistory(...)`: Walks the blockchain array state and returns the immutable custody timeline of updates for verification.
