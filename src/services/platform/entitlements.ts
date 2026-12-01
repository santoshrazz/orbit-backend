import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../config/db";

// Only immutable-by-version, non-user plan metadata is cached; tenant enablement is always read in its RLS transaction.
const cache=new Map<string,{ expires:number; modules:readonly string[] }>();
export const getPlanModuleKeys=async (planId:string,version:number,transaction:Transaction):Promise<readonly string[]> => {
	const key=`${planId}:${version}`;
	const entry=cache.get(key);
	if (entry && entry.expires>Date.now()) return entry.modules;
	const rows=await sequelize.query<{ module_key:string }>("SELECT module_key FROM orbithr.plan_modules WHERE plan_id=$plan::uuid ORDER BY module_key",{ bind:{ plan:planId },type:QueryTypes.SELECT,transaction });
	const modules=Object.freeze(rows.map(row=>row.module_key));
	if (cache.size>=1000) cache.clear();
	cache.set(key,{ modules,expires:Date.now()+60000 });
	return modules;
};
