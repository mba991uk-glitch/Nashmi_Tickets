import {defineConfig} from "@playwright/test";
export default defineConfig({testDir:"./tests/e2e",timeout:120000,use:{baseURL:process.env.TEST_BASE_URL||"http://localhost:3000",viewport:{width:390,height:844},launchOptions:process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:["--no-sandbox"]}:{}},reporter:"list"});
