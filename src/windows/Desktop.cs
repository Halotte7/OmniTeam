using System;
using System.IO;
using System.Text;
using System.Net;
using System.Drawing;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;

[assembly: AssemblyTitle("OmniTeam")]
[assembly: AssemblyProduct("OmniTeam")]
[assembly: AssemblyCompany("OmniTeam contributors")]

namespace OmniTeam {
    sealed class Surface : Form {
        public readonly WebView2 View = new WebView2();
        public readonly bool Panel;
        public readonly string Url;
        readonly Host host;
        public Surface(Host owner, bool panel) {
            host=owner; Panel=panel;
            Url="https://"+(panel?"monitor":"workspace")+".omniteam.invalid/index.html#"+(panel?"monitor":"workspace");
            Text=panel?"OmniTeam · 团队监视器":"OmniTeam";
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor=Color.White;
            AutoScaleMode=AutoScaleMode.None;
            View.Dock=DockStyle.Fill;
            Controls.Add(View);
            View.AllowExternalDrop=false;
            if(panel) {
                FormBorderStyle=FormBorderStyle.None;
                ShowInTaskbar=false;
                StartPosition=FormStartPosition.Manual;
                TopMost=true;
                BackColor=Color.FromArgb(1,2,3);
                TransparencyKey=BackColor;
                View.DefaultBackgroundColor=Color.Transparent;
            }else{
                StartPosition=FormStartPosition.CenterScreen;
                var screen=Screen.PrimaryScreen.WorkingArea;
                double factor;
                using(var g=Graphics.FromHwnd(IntPtr.Zero))factor=g.DpiX/96.0;
                MinimumSize=new Size(Math.Min((int)(960*factor),screen.Width),Math.Min((int)(640*factor),screen.Height));
                Size=new Size(Math.Min((int)(1340*factor),screen.Width),Math.Min((int)(900*factor),screen.Height));
            }
        }
        public async Task LoadSurface(CoreWebView2Environment env){
            await View.EnsureCoreWebView2Async(env);
            var core=View.CoreWebView2;
            var settings=core.Settings;
            settings.AreHostObjectsAllowed=false;
            settings.AreDevToolsEnabled=false;
            settings.AreBrowserAcceleratorKeysEnabled=false;
            settings.IsPasswordAutosaveEnabled=false;
            settings.IsGeneralAutofillEnabled=false;
            settings.AreDefaultContextMenusEnabled=false;
            settings.IsZoomControlEnabled=false;
            settings.IsStatusBarEnabled=false;
            settings.IsPinchZoomEnabled=false;
            settings.IsNonClientRegionSupportEnabled=Panel;
            core.SetVirtualHostNameToFolderMapping(new Uri(Url).Host, Path.Combine(Host.Base,"ui"),CoreWebView2HostResourceAccessKind.DenyCors);
            core.NavigationStarting+=(s,e)=>{if(e.Uri!=Url)e.Cancel=true;};
            core.FrameNavigationStarting+=(s,e)=>e.Cancel=true;
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.DownloadStarting+=(s,e)=>e.Cancel=true;
            core.WebMessageReceived+=(s,e)=>{
                if(e.Source!=Url || core.Source!=Url || e.WebMessageAsJson.Length>100000)return;
                host.FromUi(Panel,e.WebMessageAsJson);
            };
            core.Navigate(Url);
        }
        public void Post(string data){
            if(!IsDisposed && View.CoreWebView2!=null && View.CoreWebView2.Source==Url)View.CoreWebView2.PostWebMessageAsJson(data);
        }
    }

    sealed class Host {
        public static readonly string Base=AppDomain.CurrentDomain.BaseDirectory;
        readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=16000000,RecursionLimit=60};
        readonly string home;
        readonly Process node=new Process();
        readonly Surface main;
        CoreWebView2Environment env;
        Surface widget;
        bool closing,widgetWanted,workerReady,running,failed;
        int activations;
        readonly bool verify;
        readonly bool frontend;
        Stream channel;
        readonly string posFile;
        static readonly Encoding Utf8=new UTF8Encoding(false);
        public Host(bool check, bool external, string testProfile){
            frontend=external;
            verify=check;
            home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OmniTeam","data");
            if(check)home=Path.Combine(Path.GetTempPath(),"OmniTeam-verify-"+Guid.NewGuid().ToString("N"));
            #if DEBUG
            if(!check)home=Environment.GetEnvironmentVariable("OMNI_TEST_DATA")??Path.Combine(Base,"debug-data");
            #endif
            // A release test may only create a fresh GUID folder in the temporary directory.
            // No project or credential from the production database is opened.
            if(testProfile!=null) {
                home=Path.Combine(Path.GetTempPath(),"OmniTeam-acceptance-"+testProfile);
                if(Directory.Exists(home))throw new IOException("验收目录已存在");
            }
            Directory.CreateDirectory(home);
            using(new FileStream(Path.Combine(home,".startup-"+Guid.NewGuid().ToString("N")),FileMode.CreateNew,
              FileAccess.Write,FileShare.None,4096,FileOptions.DeleteOnClose)){}
            posFile=Path.Combine(home,"widget.txt");
            main=new Surface(this,false);
        }
        public void Run(System.Threading.EventWaitHandle wake,string testId){
            System.Threading.RegisteredWaitHandle waiting=null;
            main.Shown+=async delegate{
                try{
                    // Only a wake signal crosses instances. No options, files or commands.
                    waiting=System.Threading.ThreadPool.RegisterWaitForSingleObject(wake,delegate{
                        try{main.BeginInvoke((Action)(()=>{
                            if(!closing){activations++;ShowMain();}
                        }));}catch(InvalidOperationException){}
                    },null,-1,false);
                    StartWorker();
                    env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"WebView"));
                    await main.LoadSurface(env);
                    if(verify)await Verify(testId);
                }catch(Exception e){Fatal("无法启动服务。请安装 Microsoft Edge WebView2 Runtime 并检查数据目录。\n"+e.Message);}
            };
            main.FormClosing+=(s,e)=>{
                if(closing)return;
                if(!verify&&!failed&&running&&e.CloseReason==CloseReason.UserClosing){
                    var choice=MessageBox.Show(main,
                      "团队仍在工作。要立即停止并退出吗？\n\n“是”会取消在途请求，已用额度可能无法退回。\n“否”会最小化并继续工作。\n要收齐答复后再退出，请选“取消”，在任务页点击“暂存”。",
                      "OmniTeam",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
                    if(choice!=DialogResult.Yes){
                        e.Cancel=true;
                        if(choice==DialogResult.No)main.WindowState=FormWindowState.Minimized;
                        return;
                    }
                }
                closing=true;
                if(widget!=null)widget.Close();
                try{
                    if(workerReady)Send(new {cmd="exit"});
                    if(!frontend && !node.HasExited && !node.WaitForExit(5000))node.Kill();
                }catch{}
            };
            try{Application.Run(main);}
            finally{if(waiting!=null)waiting.Unregister(null);}
            if(verify){
                for(int attempt=0;attempt<10;attempt++){
                    try{Directory.Delete(home,true);break;}catch{System.Threading.Thread.Sleep(120);}
                }
            }
        }
        void Fatal(string message){
            if(closing)return;
            failed=true;
            Environment.ExitCode=1;
            if(!verify)MessageBox.Show(main,message,"OmniTeam",MessageBoxButtons.OK,MessageBoxIcon.Error);
            main.Close();
        }
        void StartWorker(){
            string proxy="";
            try{
                Uri target=new Uri("https://chatgpt.com");
                Uri p=WebRequest.GetSystemWebProxy().GetProxy(target);
                if(p!=null&&p.Scheme=="http"&&(p.Host=="127.0.0.1"||p.Host=="localhost"))proxy="http://"+p.Host+":"+p.Port;
            }catch{}
            if(frontend){
                channel=Console.OpenStandardOutput();
                workerReady=true;
                Send(new {cmd="init",home,proxy});
                Task.Run(async delegate{
                    var input=new StreamReader(Console.OpenStandardInput(),Utf8);
                    try{
                        string line;
                        while((line=await input.ReadLineAsync())!=null){
                            var message=line;
                            main.BeginInvoke((Action)(()=>Receive(message)));
                        }
                    }catch{}
                    if(!closing)try{main.BeginInvoke((Action)(()=>main.Close()));}catch{}
                });
                return;
            }
            var info=new ProcessStartInfo(Path.Combine(Base,"runtime","node.exe"),"--no-warnings worker.cjs \""+home+"\" \""+proxy+"\""){
                CreateNoWindow=true,UseShellExecute=false,WorkingDirectory=Base,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=Utf8,StandardErrorEncoding=Utf8
            };
            foreach(string k in new[]{"NODE_OPTIONS","NODE_PATH","NODE_EXTRA_CA_CERTS","NODE_REPL_EXTERNAL_MODULE","NODE_TLS_REJECT_UNAUTHORIZED"})info.EnvironmentVariables.Remove(k);
            node.StartInfo=info;
            node.EnableRaisingEvents=true;
            node.OutputDataReceived+=(s,e)=>{
                if(e.Data==null||closing)return;
                try{main.BeginInvoke((Action)(()=>Receive(e.Data)));}catch(InvalidOperationException){}
            };
            node.ErrorDataReceived+=(s,e)=>{};
            node.Exited+=delegate{
                if(!closing)try{main.BeginInvoke((Action)(()=>Fatal("本地服务已退出。请确认程序安装完整、当前用户可以写入应用数据目录。建议在默认安装位置重新打开。")));}catch(InvalidOperationException){}
            };
            node.Start();channel=node.StandardInput.BaseStream;node.BeginOutputReadLine();node.BeginErrorReadLine();
            workerReady=true;
        }
        void Send(object value){
            var bytes=Utf8.GetBytes(json.Serialize(value)+"\n");
            channel.Write(bytes,0,bytes.Length);
            channel.Flush();
        }
        public void FromUi(bool panel,string body){
            try{Send(new {cmd="ui",panel,request=json.DeserializeObject(body)});}
            catch{Fatal("本地服务通信中断。");}
        }
        async void Receive(string line){
            if(closing)return;
            try{
                var msg=json.Deserialize<Dictionary<string,object>>(line);
                var cmd=(string)msg["cmd"];
                switch(cmd){
                    case "refresh":
                        running=msg.ContainsKey("active")&&(bool)msg["active"];
                        main.Post(line);
                        if(widget!=null)widget.Post(line);
                        return;
                    case "response":
                        var recipient=(bool)msg["panel"]?widget:main;
                        if(recipient!=null)recipient.Post(line);
                        return;
                    case "window":
                        string type=(string)msg["type"];
                        if(type=="main"){ShowMain();return;}
                        widgetWanted=(bool)msg["show"];
                        if(!widgetWanted){if(widget!=null)widget.Close();return;}
                        await ShowWidget((bool)msg["small"],Convert.ToDouble(msg["scale"]));
                        return;
                    case "ready":return;
                    case "failure":Fatal("无法保存本地数据，请检查磁盘空间。");return;
                }
                var seq=msg["seq"];
                string value=msg.ContainsKey("value")?(string)msg["value"]:"";
                try{
                    switch(cmd){
                        case "protect":
                            value=Convert.ToBase64String(ProtectedData.Protect(Utf8.GetBytes(value),null,DataProtectionScope.CurrentUser));break;
                        case "unprotect":
                            value=Utf8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(value),null,DataProtectionScope.CurrentUser));break;
                        case "browse":
                            using(var picker=new FolderBrowserDialog()){
                                picker.Description="选择项目文件夹";
                                value=picker.ShowDialog(main)==DialogResult.OK?picker.SelectedPath:"";
                            }break;
                        case "reveal":
                            if(!Directory.Exists(value))throw new DirectoryNotFoundException();
                            Process.Start(new ProcessStartInfo(value){UseShellExecute=true});
                            value="";break;
                        default:return;
                    }
                    Send(new {cmd="reply",seq,value});
                }catch{Send(new {cmd="reply",seq,error=true});}
            }catch{Fatal("无法处理本地服务响应。");}
        }
        void ShowMain(){
            if(main.WindowState==FormWindowState.Minimized)main.WindowState=FormWindowState.Normal;
            main.Show();main.Activate();
        }
        async Task ShowWidget(bool small,double scale){
            bool first=widget==null;
            if(first){
                var panel=new Surface(this,true);
                widget=panel;
                panel.FormClosed+=delegate{
                    if(panel.Left!=-12000 || panel.Top!=-12000)
                        try{File.WriteAllText(posFile,panel.Left+","+panel.Top);}catch{}
                    if(!closing){
                        widget=null;widgetWanted=false;
                        Send(new {cmd="closed"});
                    }
                };
                panel.Location=new Point(-12000,-12000);
                panel.Show();
                await panel.LoadSurface(env);
                if(panel.IsDisposed||!widgetWanted)return;
            }
            var current=widget;
            if(current==null)return;
            var area=Screen.FromControl(first?main:current).WorkingArea;
            double dpi;
            using(var g=current.CreateGraphics())dpi=g.DpiX/96.0;
            int width=(int)Math.Round((small?306:356)*scale*dpi),height=(int)Math.Round((small?62:470)*scale*dpi);
            int x=first?area.Right-width-20:current.Right-width, y=first?area.Top+60:current.Top;
            if(first&&File.Exists(posFile)){
                try{
                    string[] pos=File.ReadAllText(posFile).Split(',');
                    x=int.Parse(pos[0]);y=int.Parse(pos[1]);
                    area=Screen.FromPoint(new Point(x,y)).WorkingArea;
                }catch{}
            }
            // Keep every control reachable on a small display at high Windows DPI.
            double fit=Math.Min(1.0,Math.Min((double)area.Width/width,(double)area.Height/height));
            if(fit<1.0){
                scale*=fit;
                width=(int)Math.Floor(width*fit);
                height=(int)Math.Floor(height*fit);
            }
            current.SetBounds(Math.Max(area.Left,Math.Min(x,area.Right-width)),Math.Max(area.Top,Math.Min(y,area.Bottom-height)),width,height);
            current.View.ZoomFactor=scale;
        }
        async Task Verify(string testId){
            for(int i=0;i<100;i++){
                await Task.Delay(150);
                if(await main.View.ExecuteScriptAsync("!!document.querySelector('.compose')")=="true"){
                    await main.View.ExecuteScriptAsync("window.omni.act('widget');void 0");
                    for(int k=0;k<80;k++){
                        await Task.Delay(150);
                        if(widget!=null&&widget.View.CoreWebView2!=null&&widget.TopMost&&await widget.View.ExecuteScriptAsync("!!document.querySelector('.monitor')")=="true"){
                            main.WindowState=FormWindowState.Minimized;
                            if(main.WindowState!=FormWindowState.Minimized)throw new Exception("无法最小化测试窗口");
                            using(var second=Process.Start(new ProcessStartInfo(Application.ExecutablePath,"--test-profile "+testId){UseShellExecute=false})){
                                for(int j=0;j<100;j++){
                                    await Task.Delay(60);
                                    if(second.HasExited&&second.ExitCode==0&&activations==1&&main.WindowState!=FormWindowState.Minimized){
                                        Environment.ExitCode=0;main.Close();return;
                                    }
                                }
                                throw new Exception("重复启动未恢复原窗口");
                            }
                        }
                    }
                    break;
                }
            }
            Fatal("界面自检未通过");
        }
        [STAThread] static void Main(string[] args){
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool verify=args.Length==1&&args[0]=="--health-check";
            if(verify)Environment.ExitCode=1;
            bool owner;
            Guid testId;
            string testProfile=null;
            if(args.Length>0&&args[0]=="--test-profile"){
                if(args.Length!=2||!Guid.TryParseExact(args[1],"N",out testId)){Environment.ExitCode=2;return;}
                testProfile=testId.ToString("N");
            }
            var instance=verify?Guid.NewGuid().ToString("N"):testProfile;
            #if DEBUG
            if(instance==null)instance=Guid.NewGuid().ToString("N");
            #endif
            var key=instance==null?"Local\\OmniTeam-Desktop-01":"Local\\OmniTeam-Test-"+instance;
            bool newSignal;
            using(var wake=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,key+"-Show",out newSignal))
            using(var mutex=new System.Threading.Mutex(true,key,out owner)){
                if(!owner){
                    if(!newSignal)wake.Set();
                    else if(instance==null)MessageBox.Show("旧版 OmniTeam 正在运行，请切换到原窗口。","OmniTeam");
                    return;
                }
                try{new Host(verify,args.Length==1&&args[0]=="--view"&&Console.IsInputRedirected&&Console.IsOutputRedirected,testProfile).Run(wake,instance);}
                catch(UnauthorizedAccessException){
                    Environment.ExitCode=1;
                    if(!verify&&testProfile==null)MessageBox.Show("Windows 拒绝了对应用数据目录的写入。请使用 OmniTeam 安装包的默认位置（当前用户）安装并打开，或联系设备管理员检查目录权限。无需以管理员身份运行。","OmniTeam",MessageBoxButtons.OK,MessageBoxIcon.Warning);
                }
                catch(Exception e){Environment.ExitCode=1;if(!verify&&testProfile==null)MessageBox.Show(e.Message,"OmniTeam");}
            }
        }
    }
}
