# Bounty Submission For Build & Show with the Ledger Agent Stack

In This Repo We Have An Agent with capabilities to:
1. Get Your Wallet Address 
2. Get Your Balance 
3. Send/Transfer SOL to any Address on Devnet 

---

## Setting it Up

We Use Speculos for emulating our ledger. ( Skip if you already have simulator for Solana)

### Part 1: Setting up Simulator For Solana

1. Clone the Ledger Solana app repository:
   ```bash
   git clone [https://github.com/LedgerHQ/app-solana.git](https://github.com/LedgerHQ/app-solana.git)
   cd app-solana

2. Compile the app binary (app.elf) using Ledger's official App Builder Docker image. This will compile the code specifically for the Nano S Plus model:
 ```bash
    docker run --rm -v "$(pwd):/app" ghcr.io/ledgerhq/ledger-app-builder/ledger-app-builder:latest make BOLOS_SDK=NANO_SP_SDK
```

3. Clone your Agent Repository (Open a new terminal tab, navigate outside app-solana, and run):

    ```bash 
    git clone https://github.com/YATHARTH-Sriv/ledgeragent
    cd ledgeragent
    ```

4. Create your local bin directory inside your agent project folder and move the compiled binary into it:

    ```Bash
    mkdir -p bin
    cp ../app-solana/build/nanos2/bin/app.elf bin/app.elf
    ```

5. Pull the latest Speculos emulator Docker image:

 ```bash
    docker pull ghcr.io/ledgerhq/speculos:latest
```    

6. Run the emulator in headless mode, mapping your local bin directory to the container and exposing the API port 5001:

    ```bash
    docker run --rm -it -v "$(pwd)/bin:/app" -p 5001:5001 ghcr.io/ledgerhq/speculos:latest --model nanosp --api-port 5001 --display headless -v /app/app.elf
    ```

---

## Part 2: Setting up our AI Agent


1. Clone This Repo


2. Get A Gemini API Key 

    Create a .env file with variables

    ```env
    GOOGLE_GENERATIVE_AI_API_KEY=your_gemini_api_key 
    ```

3. Install Dependencies

    ```Bash
    npm i 
    ```

4. Run Your Agent 

    ```Bash
    npx ts-node agent.ts
    ```