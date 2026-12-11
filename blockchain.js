class Block {
    constructor(index, timestamp, data, previousHash = '') {
        this.index = index;
        this.timestamp = timestamp;
        this.data = data; // Array/object of transaction elements
        this.previousHash = previousHash;
        this.nonce = 0;
        this.hash = '';
    }

    // Convert block content into a single string for hashing
    getContentStr() {
        return this.index + this.timestamp + JSON.stringify(this.data) + this.previousHash + this.nonce;
    }

    // Calculates the SHA-256 hash using native Web Crypto APIs (async)
    async calculateHash() {
        const msgUint8 = new TextEncoder().encode(this.getContentStr());
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        return hashHex;
    }

    // Simulated Proof-of-work mining (with a feedback hook to update UI asynchronously as nonces change)
    async mineBlock(difficulty, onProgress) {
        const target = Array(difficulty + 1).join("0");
        this.nonce = 0;
        this.hash = await this.calculateHash();

        while (this.hash.substring(0, difficulty) !== target) {
            this.nonce++;
            this.hash = await this.calculateHash();
            if (this.nonce % 250 === 0 && onProgress) {
                // Yield thread control back to browser to prevent page freezes and report nonce progress
                onProgress(this.nonce, this.hash);
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
        return this.hash;
    }
}

class Blockchain {
    constructor() {
        this.chain = [];
        this.difficulty = 2; // Simulated difficulty for immediate mining feedback (2 leading hex zeroes)
    }

    // Creates the genesis block asynchronously
    async init() {
        if (this.chain.length === 0) {
            const genesisBlock = new Block(0, new Date().toISOString(), {
                info: "Genesis Block - Shipment Tracking Web Ledger Initiated"
            }, "0");
            genesisBlock.hash = await genesisBlock.calculateHash();
            this.chain.push(genesisBlock);
        }
    }

    getLatestBlock() {
        return this.chain[this.chain.length - 1];
    }

    // Mines and adds a block to the chain
    async addBlock(newBlock, onProgressUpdate) {
        newBlock.previousHash = this.getLatestBlock().hash;
        await newBlock.mineBlock(this.difficulty, onProgressUpdate);
        this.chain.push(newBlock);
    }

    // Checks the integrity of the chain
    // Returns { isValid: boolean, invalidIndex: number | null, reason: string | null }
    async validateChain() {
        for (let i = 1; i < this.chain.length; i++) {
            const currentBlock = this.chain[i];
            const previousBlock = this.chain[i - 1];

            // Re-hash the block contents
            const calculatedHash = await currentBlock.calculateHash();

            if (currentBlock.hash !== calculatedHash) {
                return {
                    isValid: false,
                    invalidIndex: i,
                    reason: `Block ${i} hash has been tempered with. Re-calculated: ${calculatedHash.substring(0, 10)}... vs Stored Hash: ${currentBlock.hash.substring(0, 10)}...`
                };
            }

            if (currentBlock.previousHash !== previousBlock.hash) {
                return {
                    isValid: false,
                    invalidIndex: i,
                    reason: `Block ${i} previous hash pointer is broken. Previous block hash: ${previousBlock.hash.substring(0, 10)}... vs Current previousHash: ${currentBlock.previousHash.substring(0, 10)}...`
                };
            }
        }
        return { isValid: true, invalidIndex: null, reason: null };
    }

    // Walks the blockchain ledger to build histories for a specific shipment tracked across blocks
    getShipmentHistory(shipmentId) {
        const history = [];
        for (let i = 1; i < this.chain.length; i++) {
            const block = this.chain[i];
            // Filter blocks where tx shipment ID matches
            if (block.data && block.data.shipmentId === shipmentId) {
                history.push({
                    blockIndex: block.index,
                    blockHash: block.hash,
                    ...block.data
                });
            }
        }
        return history;
    }
}
