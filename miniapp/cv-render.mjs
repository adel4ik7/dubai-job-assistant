import{PDFDocument,rgb}from'C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pdf-lib/es/index.js';
import fontkit from './vendor/cv-fontkit.js';
import{Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,BorderStyle,ImageRun,AlignmentType,PageNumber,Footer,VerticalAlign}from'C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/docx/dist/index.mjs';
import{normalizeDraft,templateStyle,cvColumns,wrapText}from'./cv-layout.mjs';
const W=595.28,H=841.89,M=45.36,BOTTOM=44,hex=h=>rgb(...h.replace('#','').match(/../g).map(v=>parseInt(v,16)/255));
let fontBytesPromise;
async function fontBytes(){return fontBytesPromise||(fontBytesPromise=Promise.all(['/cv-font-regular.ttf','/cv-font-bold.ttf'].map(async p=>{const r=await fetch(p);if(!r.ok)throw Error('fonts');return new Uint8Array(await r.arrayBuffer());})).catch(e=>{fontBytesPromise=null;throw e;}));}
const photoBytes=d=>d.photo?Uint8Array.from(atob(d.photo.split(',')[1]),c=>c.charCodeAt(0)):null;
export async function createPDF(input,providedFonts){
 const d=normalizeDraft(input),style=templateStyle(d.template),pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);pdf.setTitle(d.name+' - CV');pdf.setAuthor('');pdf.setCreator('Job Assistant');pdf.setLanguage(d.language==='ru'?'ru-RU':'en');const bytes=providedFonts||await fontBytes(),regular=await pdf.embedFont(bytes[0],{subset:true}),bold=await pdf.embedFont(bytes[1],{subset:true});
 const supported=new Set(regular.getCharacterSet());for(const v of [d.name,d.role,...Object.values(cvColumns(d)).flat().map(s=>s.title+'\n'+s.text)])for(const c of v){if(c!=='\n'&&c!=='\r'&&c!=='\t'&&!supported.has(c.codePointAt(0)))throw Error('unsupported_glyph');}
 const ink=hex('#303A43'),muted=hex('#65717A'),accent=hex(style.accent),white=rgb(1,1,1),pages=[];const photo=d.photo?await pdf.embedJpg(photoBytes(d)):null;
 function pageAt(index){while(pages.length<=index){if(pages.length>=30)throw Error('page_limit');pages.push(pdf.addPage([W,H]));}return pages[index];}
 function line(index,text,x,y,size=10.2,font=regular,color=ink){if(text)pageAt(index).drawText(text,{x,y,font,size,color});}
 function headingLines(text,x,y,width,size,font,color,index=0){for(const v of wrapText(text,width,t=>font.widthOfTextAtSize(t,size))){line(index,v,x,y,size,font,color);y-=size*1.22;}return y;}
 function drawPhoto(page,x,y,size){if(photo){page.drawRectangle({x:x-2,y:y-2,width:size+4,height:size+4,color:white});page.drawImage(photo,{x,y,width:size,height:size});}}
 const first=pageAt(0),columns=cvColumns(d);let top=H-M;
 if(style.layout==='modern'){
  const x=photo?M+110:M,width=W-M-x,nameLines=wrapText(d.name,width,t=>bold.widthOfTextAtSize(t,26)),roleLines=wrapText(d.role,width,t=>regular.widthOfTextAtSize(t,12));const height=Math.max(112,34+nameLines.length*31.72+roleLines.length*14.64);
  first.drawRectangle({x:0,y:H-height,width:W,height,color:accent});let y=headingLines(d.name,x,H-43,width,26,bold,white);headingLines(d.role,x,y-8,width,12,regular,white);if(photo)drawPhoto(first,M,H-height-12,90);top=H-height-40;
 }else if(style.layout==='classic'){
  const width=W-2*M-(photo?104:0);let y=headingLines(d.name,M,top,width,25,bold,accent);y=headingLines(d.role,M,y-5,width,12,regular,muted);if(photo)drawPhoto(first,W-M-82,H-M-73,82);top=Math.min(y-22,photo?H-M-104:y-22);first.drawLine({start:{x:M,y:top+12},end:{x:W-M,y:top+12},thickness:.6,color:hex('#A6B2B9')});
 }
 const side=style.sidebar_mm*72/25.4,gap=style.gap_mm*72/25.4;
 function column(sections,x,width,firstTop,identity=false){let index=0,y=firstTop;const next=()=>{index++;pageAt(index);y=H-M;};const ensure=h=>{if(y-h<BOTTOM)next();};const write=(text,size,font,color,spacing=14)=>{for(const v of wrapText(text,width,t=>font.widthOfTextAtSize(t,size))){ensure(spacing);line(index,v,x,y,size,font,color);y-=spacing;}};
  if(identity){if(photo){drawPhoto(first,x,y-87,86);y-=110;}write(d.name,22,bold,accent,27);y-=5;write(d.role,11,regular,muted,15);y-=24;}
  for(const s of sections){const titleLines=wrapText(s.title,width,t=>bold.widthOfTextAtSize(t,10));ensure(titleLines.length*14+29);write(s.title,10,bold,accent,14);y-=7;write(s.text,10.2,regular,ink,14.5);y-=21;}
 }
 if(style.layout==='classic')column(columns.right,M,W-2*M,top);else{column(columns.left,M,side,top,style.layout==='professional');column(columns.right,M+side+gap,W-2*M-side-gap,top);}
 pages.forEach((p,i)=>{if(style.layout==='professional'){const x=M+side+gap/2;p.drawLine({start:{x,y:BOTTOM},end:{x,y:H-M},color:hex('#BCC8D0'),thickness:.6});}p.drawText(String(i+1),{x:W-M-10,y:22,font:regular,size:8,color:muted});});
 return new Blob([await pdf.save()],{type:'application/pdf'});
}
export async function createDOCX(input){
 const d=normalizeDraft(input),style=templateStyle(d.template),columns=cvColumns(d),accent=style.accent.slice(1),noBorder={style:BorderStyle.NONE,size:0,color:'FFFFFF'},borders={top:noBorder,bottom:noBorder,left:noBorder,right:noBorder};
 const p=(text,{bold=false,size=21,color='303A43',after=90,before=0,keepNext=false}={})=>new Paragraph({children:[new TextRun({text,bold,size,color})],spacing:{before,after,line:280},keepNext});
 const title=(text,color=accent)=>p(text,{bold:true,size:21,color,before:210,after:130,keepNext:true});
 const section=s=>[title(s.title),...s.text.split('\n').map(t=>p(t))];
 const photo=d.photo?new Paragraph({children:[new ImageRun({data:photoBytes(d),type:'jpg',transformation:{width:112,height:112},altText:{title:'CV photo',description:'User-provided photo',name:'CV photo'}})],spacing:{after:180}}):null;
 const identity=(color=accent)=>[p(d.name,{size:style.layout==='professional'?40:52,bold:true,color,after:100,keepNext:true}),p(d.role,{size:25,color,after:240,keepNext:true})];
 const children=[];
 if(style.layout==='classic'){if(photo)children.push(photo);children.push(...identity(),...columns.right.flatMap(section));}
 else{
  if(style.layout==='modern')children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:[new TableCell({children:[...(photo?[photo]:[]),...identity('FFFFFF')],shading:{fill:accent},margins:{top:220,bottom:160,left:260,right:260},borders})]})]}),p(''));
  const left=[...(style.layout==='professional'?[...(photo?[photo]:[]),...identity()]:[]),...columns.left.flatMap(section)],right=columns.right.flatMap(section);
  const cell=(content,width)=>new TableCell({width:{size:width,type:WidthType.PERCENTAGE},children:content.length?content:[p('')],verticalAlign:VerticalAlign.TOP,margins:{left:0,right:160,top:0,bottom:0},borders});
  children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},columnWidths:[3100,5500],rows:[new TableRow({cantSplit:false,children:[cell(left,36),cell(right,64)]})]}));
 }
 const doc=new Document({creator:'',title:d.name+' - CV',description:'User-provided facts; '+style.name,styles:{default:{document:{run:{font:'Arial',size:21},paragraph:{spacing:{after:90,line:280}}}}},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:907,bottom:907,left:907,right:907}}},footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[new TextRun({children:[PageNumber.CURRENT],size:16,color:'65717A'})]})]})},children}]});return Packer.toBlob(doc);
}
