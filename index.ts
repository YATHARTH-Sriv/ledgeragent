import { DeviceManagementKitBuilder, DeviceActionStatus } from "@ledgerhq/device-management-kit";
import { speculosTransportFactory } from "@ledgerhq/device-transport-kit-speculos";
import { SignerSolanaBuilder } from "@ledgerhq/device-signer-kit-solana";
import { Transaction, SystemProgram, PublicKey, Connection } from "@solana/web3.js";

const SPECULOS_URL = "http://localhost:5001";
const DERIVATION_PATH = "44'/501'/0'/0'";

async function pressButton(action: "left" | "right" | "both") {
    try {
        await fetch(`${SPECULOS_URL}/button/${action}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "press-and-release" }),
        });
    } catch (error) {
        console.error(`[Speculos] Error pressing button ${action}:`, error);
    }
}

async function getEventCount(): Promise<number> {
    try {
        const res = await fetch(`${SPECULOS_URL}/events`);
        if (!res.ok) return 0;
        const data = (await res.json()) as { events: any[] };
        return data.events.length;
    } catch {
        return 0;
    }
}

function startAutoApprover(startingEventIndex: number = 0) {
    console.log("\n[Auto-Approver] Initialized and monitoring Speculos screen...");
    let lastScreenText = "";

    const interval = setInterval(async () => {
        try {
            const res = await fetch(`${SPECULOS_URL}/events`);
            if (!res.ok) return;

            const data = (await res.json()) as { events: { text: string }[] };
            const newEvents = data.events.slice(startingEventIndex);
            const texts = newEvents.map((e) => e.text);
            const screenText = texts.join(" ").trim();

            if (screenText && screenText !== lastScreenText) {
                console.log(`[Speculos Screen] "${screenText}"`);
                lastScreenText = screenText;

                const lowerText = screenText.toLowerCase();

                if (
                    lowerText.includes("approve") ||
                    lowerText.includes("accept") ||
                    lowerText.includes("sign transaction")
                ) {
                    console.log(`[Auto-Approver] ==> Final Sign Confirmation Detected! Pressing BOTH buttons to authorize.`);
                    await pressButton("both");
                } else if (
                    lowerText.includes("transfer") ||
                    lowerText.includes("recipient") ||
                    lowerText.includes("amount") ||
                    lowerText.includes("review") ||
                    lowerText.includes("destination") ||
                    lowerText.includes("fee")
                ) {
                    console.log(`[Auto-Approver] ==> Detail screen detected. Pressing RIGHT button to page.`);
                    await pressButton("right");
                }
            }
        } catch (err) {

        }
    }, 400);

    return () => clearInterval(interval);
}

async function discoverDevice(dmk: any): Promise<any> {
    return new Promise((resolve, reject) => {
        let subscription: any;
        subscription = dmk.startDiscovering({}).subscribe({
            next: (device: any) => {
                console.log(`[DMK] Discovered device: ${device.deviceModel.name}`);
                if (subscription) subscription.unsubscribe();
                resolve(device);
            },
            error: (err: any) => reject(err),
        });
    });
}

// Connects to the Speculos Ledger emulator and returns the derived Solana address.
export async function getAgentAddress(): Promise<string> {
    const dmk = new DeviceManagementKitBuilder()
        .addTransport(speculosTransportFactory(SPECULOS_URL))
        .build();

    try {
        const device = await discoverDevice(dmk);
        const sessionId = await dmk.connect({ device });
        console.log(`[DMK] Session established.`);

        const signerSolana = new SignerSolanaBuilder({
            dmk,
            sessionId,
            originToken: "dummy",
        }).build();

        const address = await new Promise<string>((resolve, reject) => {
            const { observable } = signerSolana.getAddress(DERIVATION_PATH);
            observable.subscribe({
                next: (state) => {
                    if (state.status === DeviceActionStatus.Completed) resolve(state.output);
                    else if (state.status === DeviceActionStatus.Error) reject(state.error);
                },
                error: (err) => reject(err),
            });
        });

        await dmk.close();
        return address;
    } catch (error) {
        await dmk.close();
        throw error;
    }
}


// Checks the balance of a Solana address on the Devnet cluster.
export async function getSolanaBalance(address: string): Promise<number> {
    const connection = new Connection("https://api.devnet.solana.com", "confirmed");
    const pubkey = new PublicKey(address);
    const lamports = await connection.getBalance(pubkey);
    return lamports / 1_000_000_000; // Convert lamports to SOL
}


// Builds, signs, and broadcasts a Solana SOL transfer transaction on Devnet using Speculos.
export async function executeTransfer(toAddress: string, amountSOL: number): Promise<string> {
    console.log(`[Ledger] Initializing transaction: Send ${amountSOL} SOL to ${toAddress}`);
    const dmk = new DeviceManagementKitBuilder()
        .addTransport(speculosTransportFactory(SPECULOS_URL))
        .build();

    try {
        const device = await discoverDevice(dmk);
        const sessionId = await dmk.connect({ device });
        console.log(`[DMK] Session established.`);

        const signerSolana = new SignerSolanaBuilder({
            dmk,
            sessionId,
            originToken: "dummy",
        }).build();

        // Retrieve derived address to use as the from address
        const fromAddress = await new Promise<string>((resolve, reject) => {
            const { observable } = signerSolana.getAddress(DERIVATION_PATH);
            observable.subscribe({
                next: (state) => {
                    if (state.status === DeviceActionStatus.Completed) resolve(state.output);
                    else if (state.status === DeviceActionStatus.Error) reject(state.error);
                },
                error: (err) => reject(err),
            });
        });

        const fromPubkey = new PublicKey(fromAddress);
        const toPubkey = new PublicKey(toAddress);

        const transaction = new Transaction().add(
            SystemProgram.transfer({
                fromPubkey,
                toPubkey,
                lamports: Math.round(amountSOL * 1_000_000_000), // Convert SOL to lamports
            })
        );

        console.log("[Solana] Fetching live Devnet blockhash...");
        const connection = new Connection("https://api.devnet.solana.com", "confirmed");
        const { blockhash } = await connection.getLatestBlockhash();

        transaction.recentBlockhash = blockhash;
        transaction.feePayer = fromPubkey;

        const serializedTx = transaction.compileMessage().serialize();
        console.log(`[Solana] Raw message payload compiled (${serializedTx.length} bytes)`);

        // Get the starting event offset to ignore prior events
        const startingEventIndex = await getEventCount();

        // Declare the stop auto-approver handle
        let stopAutoApprover: () => void = () => { };

        // ARM the auto-approver first so it is listening the exact millisecond the device changes state
        console.log("[Solana] Arming screen event listeners...");
        stopAutoApprover = startAutoApprover(startingEventIndex);

        console.log("[Solana] Sending transaction to Speculos for signing...");
        const signPromise = new Promise<Uint8Array>((resolve, reject) => {
            const { observable } = signerSolana.signTransaction(DERIVATION_PATH, serializedTx);

            observable.subscribe({
                next: (state) => {
                    if (state.status === DeviceActionStatus.Completed) {
                        resolve(state.output);
                    } else if (state.status === DeviceActionStatus.Error) {
                        reject(state.error);
                    }
                },
                error: (err) => reject(err),
            });
        });

        // Await the signature resolution stream safely
        const signature = await signPromise;
        stopAutoApprover();

        console.log(`[Ledger] Transaction signed successfully.`);
        transaction.addSignature(fromPubkey, Buffer.from(signature));

        if (!transaction.verifySignatures()) {
            throw new Error("Cryptographic signature verification failed");
        }

        console.log("[Solana] Broadcasting live signed transaction to Devnet Cluster...");
        const wireTransaction = transaction.serialize();
        const txSignature = await connection.sendRawTransaction(wireTransaction, {
            skipPreflight: false,
            preflightCommitment: "confirmed"
        });

        console.log("[Solana] Awaiting transaction confirmation block...");
        await connection.confirmTransaction(txSignature, "confirmed");

        await dmk.close();
        return txSignature;
    } catch (error) {
        await dmk.close();
        throw error;
    }
}

async function main() {
    console.log("==================================================");
    console.log("   Ledger Agent Stack - Zero to Broadcasted Tx     ");
    console.log("==================================================");

    try {
        const address = await getAgentAddress();
        console.log(`\nDerived Address: ${address}\n`);

        const balance = await getSolanaBalance(address);
        console.log(`Devnet Balance: ${balance} SOL\n`);

        const recipient = "6k5WcfCpYZ77wUhXZLsr44skoNX2RUX45wp4DVAEHBvn";
        const txSig = await executeTransfer(recipient, 0.01);

        console.log(`\n🎯 TRANSACTION SUCCESSFULLY BROADCASTED AND CONFIRMED!`);
        console.log(`Explorer Link: https://explorer.solana.com/tx/${txSig}?cluster=devnet`);
        console.log("==================================================\n");
    } catch (err) {
        console.error("Direct run failed:", err);
    }
}

if (require.main === module) {
    main()
        .then(() => {
            process.exit(0);
        })
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}