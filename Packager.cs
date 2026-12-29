using System;
using System.IO;
using System.Drawing;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

class Packager : Form {
    readonly Dictionary<string, TextBox> fields = new Dictionary<string, TextBox>();
    readonly Dictionary<string, CheckBox> flags = new Dictionary<string, CheckBox>();
    readonly ListBox mods = new ListBox();
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly TextBox log = new TextBox();
    readonly Color green = Color.FromArgb(11,100,91);
    readonly Color ink = Color.FromArgb(28,44,57);
    bool busy;

    T Add<T>(T item,int x,int y,int w,int h) where T:Control {
        item.SetBounds(x,y,w,h);
        Controls.Add(item);
        return item;
    }
    Label LabelAt(string text,int x,int y,int w) {
        return Add(new Label{Text=text,TextAlign=ContentAlignment.MiddleLeft},x,y,w,28);
    }
    Button Btn(string text,int x,int y,int w,Action action,bool primary=false) {
        var b=Add(new Button{Text=text,FlatStyle=FlatStyle.Flat,BackColor=primary?green:Color.White,
            ForeColor=primary?Color.White:ink,Cursor=Cursors.Hand},x,y,w,34);
        b.FlatAppearance.BorderColor=primary?green:Color.FromArgb(198,211,215);
        b.Click+=delegate { try { action(); } catch(Exception ex) { MessageBox.Show(ex.Message); } };
        return b;
    }
    void Field(string key,string label,int x,int y,int w,string value="",bool path=false) {
        LabelAt(label,x,y,86);
        var t=Add(new TextBox{Text=value},x+88,y+2,w-88-(path?76:0),28);
        fields[key]=t;
        if(path) Btn("浏览",x+w-68,y-2,68,delegate { Folder(p=>t.Text=p); });
    }
    void Flag(string key,string label,int x,int y,bool value=true) {
        flags[key]=Add(new CheckBox{Text=label,Checked=value},x,y,200,29);
    }
    void Folder(Action<string> action) {
        using(var d=new FolderBrowserDialog()){ if(d.ShowDialog()==DialogResult.OK) action(d.SelectedPath); }
    }
    void AddMods(string[] paths) {
        foreach(var p in paths) if(!mods.Items.Contains(p)) mods.SelectedIndex=mods.Items.Add(p);
    }
    void Shift(int delta) {
        int i=mods.SelectedIndex;
        if(i<0 || i+delta<0 || i+delta>=mods.Items.Count) return;
        var item=mods.Items[i];
        mods.Items.RemoveAt(i);
        mods.Items.Insert(i+delta,item);
        mods.SelectedIndex=i+delta;
    }
    string Config() {
        var c=new Dictionary<string,object>();
        foreach(var f in fields) c[f.Key]=f.Value.Text.Trim();
        foreach(var f in flags) c[f.Key]=f.Value.Checked;
        c["mods"]=mods.Items.Cast<string>().ToArray();
        return json.Serialize(c);
    }
    void Restore(string file) {
        var c=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
        foreach(var f in fields) if(c.ContainsKey(f.Key)) f.Value.Text=(string)c[f.Key];
        foreach(var f in flags) if(c.ContainsKey(f.Key)) f.Value.Checked=(bool)c[f.Key];
        mods.Items.Clear();
        AddMods(((System.Collections.IEnumerable)c["mods"]).Cast<string>().ToArray());
    }
    void Print(object sender,DataReceivedEventArgs e) {
        if(e.Data!=null && !IsDisposed) BeginInvoke(new Action(()=>log.AppendText(e.Data+Environment.NewLine)));
    }
    async void StartBuild(bool check) {
        if(busy) return;
        busy=true;
        foreach(Control item in Controls) if(item!=log) item.Enabled=false;
        log.Text=check?"正在校验…\r\n":"正在构建…\r\n";
        string file=null;
        try {
            file=Path.GetTempFileName();
            File.WriteAllText(file,Config());
            using(var proc=new Process()) {
                proc.StartInfo=new ProcessStartInfo("node","\""+Path.Combine(Application.StartupPath,"pack.mjs")+"\" \""+file+"\""+(check?" --check":"")){
                    UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,
                    StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8,WorkingDirectory=Application.StartupPath};
                proc.OutputDataReceived+=Print;
                proc.ErrorDataReceived+=Print;
                proc.Start();
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                await Task.Run(()=>proc.WaitForExit());
                log.AppendText(proc.ExitCode==0?(check?"校验通过":"打包成功"):"操作失败");
            }
        } catch(Exception ex) { log.AppendText(ex.Message); }
        finally {
            busy=false;
            foreach(Control item in Controls) item.Enabled=true;
            if(file!=null) File.Delete(file);
        }
    }
    public Packager(string[] args) {
        Text="HoC Packager";
        Font=new Font("Microsoft YaHei UI",10);
        ForeColor=ink;
        BackColor=Color.FromArgb(244,247,248);
        StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;
        ClientSize=new Size(928,686);
        AutoScroll=true;
        AutoScaleMode=AutoScaleMode.Dpi;
        AutoScaleDimensions=new SizeF(96,96);
        var header=LabelAt("HoC   /   整合包制作工具",24,14,360);
        header.Font=new Font(Font.FontFamily,15,FontStyle.Bold);
        header.Height=38;
        header.ForeColor=green;
        Btn("打开配置",680,16,106,delegate {
            using(var d=new OpenFileDialog{Filter="JSON|*.json"}) if(d.ShowDialog()==DialogResult.OK) Restore(d.FileName);
        });
        Btn("保存配置",796,16,108,delegate {
            using(var d=new SaveFileDialog{Filter="JSON|*.json",FileName="pack.json"}) if(d.ShowDialog()==DialogResult.OK) File.WriteAllText(d.FileName,Config());
        });
        Field("core","Core 源码",24,68,880,"",true);
        var version=LabelAt("选择可信的 Core 版本目录",24,100,422);
        version.ForeColor=green;
        fields["core"].TextChanged+=delegate {
            try {
                var m=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(fields["core"].Text,"package.json")));
                version.Text=m["name"]+"   /   v"+m["version"];
            } catch { version.Text="请选择有效的 Core 版本目录"; }
        };
        Field("name","整合包名",24,136,422);
        Field("id","唯一标识",24,176,422);
        Field("version","版本号",24,216,422,"1.0.0");
        Field("author","制作人",24,256,422);
        LabelAt("作者附加声明",24,294,422);
        fields["statement"]=Add(new TextBox{Multiline=true,MaxLength=2000,ScrollBars=ScrollBars.Vertical},24,327,422,96);
        LabelAt("内嵌模组   /   拖入 .hocpkg 或目录",478,100,422);
        Add(mods,478,137,426,116);
        mods.IntegralHeight=false;
        mods.HorizontalScrollbar=true;
        mods.AllowDrop=true;
        mods.DragEnter+=(s,e)=>{if(e.Data.GetDataPresent(DataFormats.FileDrop))e.Effect=DragDropEffects.Copy;};
        mods.DragDrop+=(s,e)=>AddMods((string[])e.Data.GetData(DataFormats.FileDrop));
        Btn("添加文件",478,260,94,delegate {
            using(var d=new OpenFileDialog{Filter="HoC|*.hocpkg",Multiselect=true}) if(d.ShowDialog()==DialogResult.OK) AddMods(d.FileNames);
        });
        Btn("添加目录",580,260,94,()=>Folder(p=>AddMods(new[]{p})));
        Btn("上移",682,260,66,()=>Shift(-1));
        Btn("下移",756,260,66,()=>Shift(1));
        Btn("移除",830,260,74,delegate { if(mods.SelectedIndex>=0) mods.Items.RemoveAt(mods.SelectedIndex); });
        Flag("noAuto","禁止自动下载更新",478,306);
        Flag("quiet","关闭更新提醒",694,306);
        Flag("skip","跳过启动器",478,338);
        Flag("hideManual","隐藏手动更新入口",694,338,false);
        Flag("manage","允许玩家管理模组",478,370);
        Flag("onlyMods","仅内嵌所选模组",694,370,false);
        Flag("android","Android  APK",478,402);
        Flag("windows","Windows  ZIP",694,402);
        Field("java","JDK 21",24,444,422,Environment.GetEnvironmentVariable("JAVA_HOME")??"",true);
        Field("sdk","SDK 36",478,444,426,Environment.GetEnvironmentVariable("ANDROID_HOME")??"",true);
        Field("output","输出目录",24,486,880,"",true);
        Add(log,24,534,880,84);
        log.Multiline=true;
        log.Height=84;
        log.ReadOnly=true;
        log.BackColor=Color.White;
        log.ScrollBars=ScrollBars.Vertical;
        log.Text="标识示例   studio.example     ·     需要 Node.js 22.12+、npm 和 FFmpeg\r\nAndroid 签名备份    %LOCALAPPDATA%\\HoC-Packager\\keys";
        Btn("检查兼容性",630,634,130,()=>StartBuild(true));
        Btn("开始打包",772,634,132,()=>StartBuild(false),true);
        FormClosing+=(s,e)=>{if(busy)e.Cancel=true;};
        if(args.Length>0) Restore(args[0]);
    }
    [STAThread] static void Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { Application.Run(new Packager(args)); } catch(Exception e) { MessageBox.Show(e.Message); }
    }
}
