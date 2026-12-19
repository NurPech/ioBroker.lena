// This file extends the AdapterConfig type from "@iobroker/types"

// Augment the globally declared type ioBroker.AdapterConfig
declare global {
    namespace ioBroker {
        interface AdapterConfig {
            /** Web instance that loads the extension, e.g. "web.0", or "*" for all web instances */
            webInstance: string;
        }
    }
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};
