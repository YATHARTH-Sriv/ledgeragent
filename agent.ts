import { generateText, tool, stepCountIs } from 'ai';
import { google } from '@ai-sdk/google';
import { z } from 'zod';
import * as dotenv from 'dotenv';
import * as readline from 'readline';
import { getAgentAddress, getSolanaBalance, executeTransfer } from './index';

dotenv.config();

if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error("GOOGLE_GENERATIVE_AI_API_KEY is not set in the .env file");
    process.exit(1);
}

const model = google('gemini-3.1-flash-lite');

async function handleAgentCommand(userInput: string) {
    console.log(`\n🤖 Agent is thinking...`);
    try {
        const result = await generateText({
            model: model,
            prompt: userInput,
            system: `You are a secure autonomous Solana agent. Your wallet is anchored to a physical Ledger hardware security module (simulated via Speculos).
You have access to tools to fetch your wallet address, check the SOL balance of any address, and execute transfers of SOL.
Before doing any transfer, you MUST:
1. Call get_wallet_address to find your own address.
2. Call get_wallet_balance on your own address to verify you have enough SOL (remember that transaction fees also cost a tiny amount of SOL).
3. If you have enough SOL, explain the plan to the user and call execute_transfer.
4. If you don't have enough SOL, inform the user about the deficit and refuse the transfer.
All operations are executed on the Solana Devnet cluster. Make sure to present transaction confirmation/explorer links to the user upon successful execution.`,
            stopWhen: stepCountIs(5),
            tools: {
                get_wallet_address: tool({
                    description: "Get the agent's derived Solana wallet address from the Ledger hardware device.",
                    inputSchema: z.object({}),
                    execute: async () => {
                        console.log(" [Tool] Querying Ledger device for derived Solana address...");
                        const address = await getAgentAddress();
                        console.log(` [Tool] Retrieved Address: ${address}`);
                        return { address };
                    }
                }),
                get_wallet_balance: tool({
                    description: "Get the current Solana devnet balance (in SOL) of a specific wallet address.",
                    inputSchema: z.object({
                        address: z.string().describe("The Solana public key (base58) to check the balance of.")
                    }),
                    execute: async ({ address }) => {
                        console.log(` [Tool] Fetching Solana devnet balance for: ${address}...`);
                        const balance = await getSolanaBalance(address);
                        console.log(` [Tool] Balance: ${balance} SOL`);
                        return { balance };
                    }
                }),
                execute_transfer: tool({
                    description: "Execute a live transfer of SOL from the Ledger wallet to a recipient address on Devnet.",
                    inputSchema: z.object({
                        recipient: z.string().describe("The destination Solana public key (base58) to send SOL to."),
                        amount: z.number().describe("The amount of SOL to transfer.")
                    }),
                    execute: async ({ recipient, amount }) => {
                        console.log(` [Tool] Executing transfer of ${amount} SOL to ${recipient}...`);
                        const txSig = await executeTransfer(recipient, amount);
                        console.log(` [Tool] Transfer successful! Tx Signature: ${txSig}`);
                        return {
                            success: true,
                            signature: txSig,
                            explorerUrl: `https://explorer.solana.com/tx/${txSig}?cluster=devnet`
                        };
                    }
                })
            }
        });

        console.log(`\n Agent Response:\n${result.text}\n`);
    } catch (error) {
        console.error("\n Agent encountered an error:", error);
    }
}

function startCLI() {
    console.log("==================================================");
    console.log("      Ledger Solana AI Agent CLI (Devnet)         ");
    console.log("==================================================");
    console.log("Ask the agent to check balance, retrieve its wallet");
    console.log("address, or send SOL. Type 'exit' to quit.\n");

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    const promptUser = () => {
        rl.question("User > ", async (input) => {
            if (input.trim().toLowerCase() === "exit") {
                console.log("Goodbye!");
                rl.close();
                process.exit(0);
            }

            if (input.trim()) {
                await handleAgentCommand(input);
            }
            promptUser();
        });
    };

    promptUser();
}

startCLI();
