import type { CommandContext } from "./types";
import coinFlip from "./coinFlip";

export default async function functionHandler(ctx: CommandContext) {
  const cmd = ctx.text.replaceAll("uwu:", '').trim().toLowerCase(); //uwu: 
  switch (cmd) {
  
    case "coinflip":
        const side = await coinFlip(ctx.channel, ctx.text);
        await ctx.reply(side);
        break;
    default:
        
        break;
}
}
