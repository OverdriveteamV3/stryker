import {NextRequest,NextResponse} from "next/server";
import {internetOn,setInternet} from "../../link";
export async function GET(){return NextResponse.json({online:internetOn()})}
export async function POST(req:NextRequest){const body=await req.json().catch(()=>({})) as {online?:boolean};setInternet(body?.online!==false);return NextResponse.json({online:internetOn()})}
