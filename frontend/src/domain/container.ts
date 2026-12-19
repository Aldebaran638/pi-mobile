// The single dev container chat target. Its cwd and sessionFile are pseudo paths: the server keeps the agent inside the container.
export const containerKey = "container:pi-mobile-dev";
export const containerTarget = {cwd:containerKey,sessionFile:containerKey};
export const isContainerKey = (value?:string)=>value===containerKey;
export const isContainerCwd = (value?:string)=>!!value&&value.startsWith("container:");
