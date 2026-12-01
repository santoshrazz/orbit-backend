import { loadEnvironment } from "../config/load-env";
import { validateEnvironment } from "../config/environment";

loadEnvironment();
validateEnvironment();
console.log("Backend configuration is valid.");
