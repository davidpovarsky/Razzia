import UIKit
import WebKit
import CryptoKit

private func requiredSetting(_ name: String) -> String {
    guard let value=ProcessInfo.processInfo.environment[name], !value.isEmpty else { fatalError("Missing native QA configuration: \(name)") }
    return value
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration=UISceneConfiguration(name:"Default",sessionRole:session.role)
        configuration.delegateClass=StudioSceneDelegate.self
        return configuration
    }
}

final class StudioSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let windowScene=scene as? UIWindowScene else { return }
        let window=UIWindow(windowScene:windowScene)
        window.rootViewController=StudioViewController()
        window.makeKeyAndVisible()
        self.window=window
    }
}

final class StudioViewController: UIViewController, WKNavigationDelegate {
    private let web: WKWebView = {
        let configuration=WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        return WKWebView(frame:.zero,configuration:configuration)
    }()
    private let status = UILabel()
    private var timer: Timer?
    private var capturing = false
    private var pendingRecord = false
    private var recordCount = 0
    private var keyboardFrame = CGRect.zero
    private var keyboardVisible = false
    private var navigationError = ""
    private let sourceCommit = requiredSetting("STUDIO_QA_SOURCE_COMMIT")
    private let indexSHA = requiredSetting("STUDIO_QA_INDEX_SHA256")
    private let runID = requiredSetting("STUDIO_QA_RUN_ID")
    private let entryURL = URL(string:requiredSetting("STUDIO_QA_URL"))!
    private let requestedUILanguage = requiredSetting("STUDIO_QA_UI_LANGUAGE")
    private var languageNavigationPaths = Set<String>()
    private var evidenceDirectory: URL { FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent("runs").appendingPathComponent(runID) }
    private let leafSHA = requiredSetting("STUDIO_QA_LEAF_SHA256")
    private let snapshotJS = #"""
    (() => {
      const roots=[document];
      for(let index=0;index<roots.length && index<64;index++){
        const nodes=roots[index].querySelectorAll('*');
        for(let n=0;n<Math.min(nodes.length,6000) && roots.length<64;n++){
          if(nodes[n].shadowRoot)roots.push(nodes[n].shadowRoot);
        }
      }
      const queryAll=selector=>roots.flatMap(root=>Array.from(root.querySelectorAll(selector)));
      const queryOne=selector=>{for(const root of roots){const found=root.querySelector(selector);if(found)return found;}return null;};
      let focused=document.activeElement;
      for(let depth=0;focused?.shadowRoot?.activeElement && depth<64;depth++)focused=focused.shadowRoot.activeElement;
      const rect = el => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
      const describe = el => ({
        tag:el.tagName.toLowerCase(), id:el.id, testid:el.getAttribute('data-testid')||'',
        type:el.getAttribute('type')||'', text:(el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,220),
        value:('value' in el && !['hidden','password'].includes(el.type))?String(el.value).slice(0,300):'',
        href:el.getAttribute('href')||'', rect:rect(el),
        fontSize:getComputedStyle(el).fontSize,
        context:(el.closest('article.game-card')?.querySelector('.game-title')?.textContent||'').trim(),
        expanded:el.closest('[data-testid="simple-card"]')?.getAttribute('data-expanded')||'',
        screenKind:el.closest('[data-testid="simple-card"]')?.getAttribute('data-screen-kind')||'',
        screenId:el.closest('[data-testid="simple-card"]')?.getAttribute('data-screen-id')||''
      });
      return {
        href:location.href,title:document.title,ready:document.readyState,userAgent:navigator.userAgent,openShadowRootCount:roots.length-1,locale:document.documentElement.lang,direction:document.documentElement.dir,
        javascriptErrors:window.__studioNativeQAErrors||[],
        requests:window.__studioNativeRequests||[],
        loadedScripts:Array.from(document.scripts).filter(script=>script.src).map(script=>new URL(script.src,location.href)).filter(url=>url.origin===location.origin).map(url=>url.pathname),
        editorPanel:(() => { const panel=queryOne('[data-testid="editor-panel-edit"]'); if(!panel)return null;const r=rect(panel);return {rect:r,visible:r.width>0&&r.height>0&&getComputedStyle(panel).visibility!=='hidden'&&getComputedStyle(panel).display!=='none'}; })(),
        previewLocales:queryAll('[data-preview-locale]').map(el=>({locale:el.getAttribute('data-preview-locale'),theme:el.getAttribute('data-theme-id')||el.getAttribute('data-theme')||'',phase:el.getAttribute('data-ready-phase')||el.getAttribute('data-phase')||'',rect:rect(el)})).filter(item=>item.rect.width>0&&item.rect.height>0&&item.rect.y+item.rect.height>0&&item.rect.y<innerHeight),
        sandboxPreviewCount:queryAll('[data-testid="package-runtime-frame"]').filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0).length,
        bodyStructure:Array.from(document.body.children).slice(0,12).map(el=>({tag:el.tagName,id:el.id,className:String(el.className),children:el.children.length,shadow:!!el.shadowRoot})),
        storageKeys:Object.keys(localStorage).filter(key=>!key.toLowerCase().includes('secret')),
        resourceFailures:performance.getEntriesByType('resource').filter(e=>e.responseStatus>=400).map(e=>({name:e.name.split('?')[0],status:e.responseStatus})),
        viewport:{width:innerWidth,height:innerHeight,scrollX,scrollY,dpr:devicePixelRatio},
        visualViewport:window.visualViewport?{width:visualViewport.width,height:visualViewport.height,offsetTop:visualViewport.offsetTop,offsetLeft:visualViewport.offsetLeft,scale:visualViewport.scale}:null,
        document:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,scrollHeight:document.documentElement.scrollHeight},
        focused:focused?describe(focused):null,
        simple:!!queryOne('[data-testid="simple-editor"]'),
        selectedCard:queryOne('[data-testid="simple-card"][data-expanded="true"]')?.getAttribute('data-screen-id')||'',
        selectedFields:queryOne('[data-testid="simple-card-fields"]')?rect(queryOne('[data-testid="simple-card-fields"]')):null,
        elements:Array.from(queryAll('button,a,input:not([type=hidden]):not([type=password]),textarea,select')).map(describe),
        gameLinks:Array.from(queryAll('article.game-card[data-game-id]')).map(card=>({id:card.getAttribute('data-game-id'),title:card.querySelector('.game-title')?.textContent?.trim()||'',href:card.querySelector('a[href^="/manager/quizz/"]')?.getAttribute('href')||'',rect:card.querySelector('a[href^="/manager/quizz/"]')?rect(card.querySelector('a[href^="/manager/quizz/"]')):null}))
      };
    })()
    """#

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        try? FileManager.default.createDirectory(at:evidenceDirectory,withIntermediateDirectories:true)
        status.text = "Native iPad QA · \(sourceCommit.prefix(8))"
        status.font = .systemFont(ofSize: 11)
        status.accessibilityIdentifier = "native-qa-state"
        status.isAccessibilityElement = true
        let record = UIButton(type: .system)
        record.setTitle("Record", for: .normal)
        record.accessibilityIdentifier = "native-qa-record"
        record.addTarget(self, action: #selector(recordPhase), for: .touchUpInside)
        let dismiss = UIButton(type:.system)
        dismiss.setTitle("Dismiss keyboard",for:.normal)
        dismiss.accessibilityIdentifier = "native-qa-dismiss-keyboard"
        dismiss.addTarget(self,action:#selector(dismissKeyboard),for:.touchUpInside)
        let toolbar = UIStackView(arrangedSubviews: [status, dismiss, record])
        toolbar.axis = .horizontal
        toolbar.alignment = .center
        toolbar.spacing = 8
        [toolbar,web].forEach { $0.translatesAutoresizingMaskIntoConstraints=false;view.addSubview($0) }
        NSLayoutConstraint.activate([
            toolbar.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor,constant:8),
            toolbar.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor,constant:-8),
            toolbar.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),
            toolbar.heightAnchor.constraint(equalToConstant:30),
            web.topAnchor.constraint(equalTo:toolbar.bottomAnchor),
            web.leadingAnchor.constraint(equalTo:view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo:view.bottomAnchor)
        ])
        let errorScript = #"""
        window.__studioNativeQAErrors=[];
        window.__studioNativeRequests=[];
        const safeMessage = value => String(value||'').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[redacted]').replace(/([?&](?:token|code|secret)=)[^&\s]+/gi,'$1[redacted]').slice(0,600);
        addEventListener('error', event=>window.__studioNativeQAErrors.push({kind:'error',message:safeMessage(event.message),file:String(event.filename||'').split('?')[0]}));
        addEventListener('unhandledrejection', event=>window.__studioNativeQAErrors.push({kind:'unhandledrejection',message:safeMessage(event.reason?.message||event.reason)}));
        const pathname = input => {try{return new URL(typeof input==='string'?input:input.url,location.href).pathname;}catch{return '[invalid URL]';}};
        const recordRequest = row => {if(window.__studioNativeRequests.length<100)window.__studioNativeRequests.push(row);};
        const originalFetch=window.fetch;
        window.fetch=function(input,options){
          const meta={method:String(options?.method||input?.method||'GET').toUpperCase(),pathname:pathname(input)};
          return Reflect.apply(originalFetch,this,arguments).then(response=>{recordRequest({...meta,status:response.status});return response;},error=>{recordRequest({...meta,status:null,error:String(error?.name||'NetworkError')});throw error;});
        };
        const xhrMeta=new WeakMap(), originalOpen=XMLHttpRequest.prototype.open, originalSend=XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open=function(method,url){xhrMeta.set(this,{method:String(method).toUpperCase(),pathname:pathname(String(url))});return Reflect.apply(originalOpen,this,arguments);};
        XMLHttpRequest.prototype.send=function(){this.addEventListener('loadend',()=>recordRequest({...xhrMeta.get(this),status:this.status,error:this.status===0?'network-or-abort':null}),{once:true});return Reflect.apply(originalSend,this,arguments);};
        """#
        web.configuration.userContentController.addUserScript(WKUserScript(source:errorScript,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        web.navigationDelegate = self
        web.accessibilityIdentifier = "native-studio-webview"
        web.scrollView.keyboardDismissMode = .none
        NotificationCenter.default.addObserver(self, selector:#selector(keyboardChanged(_:)),name:UIResponder.keyboardWillChangeFrameNotification,object:nil)
        NotificationCenter.default.addObserver(self, selector:#selector(keyboardHidden(_:)),name:UIResponder.keyboardWillHideNotification,object:nil)
        precondition(entryURL.scheme=="https" && entryURL.host=="127.0.0.1" && entryURL.port != nil,"Native QA requires the configured loopback HTTPS origin")
        precondition(["he","en"].contains(requestedUILanguage),"Unsupported UI language")
        web.load(URLRequest(url:entryURL,cachePolicy:.reloadIgnoringLocalCacheData))
        timer = Timer.scheduledTimer(withTimeInterval:2.5,repeats:true) { [weak self] _ in self?.snapshot(record:false) }
    }

    @objc private func keyboardChanged(_ notification: Notification) {
        keyboardFrame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect ?? .zero
        keyboardVisible = keyboardFrame.intersects(view.window?.bounds ?? view.bounds) && keyboardFrame.height > 80
    }
    @objc private func keyboardHidden(_ notification: Notification) { keyboardVisible=false }
    @objc private func recordPhase() { snapshot(record:true) }
    @objc private func dismissKeyboard() { web.endEditing(true) }

    private func applyRequestedLanguage(toObservedHref href:String) {
        guard let observed=URL(string:href), observed.scheme==entryURL.scheme, observed.host==entryURL.host, observed.port==entryURL.port,
              observed.path.hasPrefix("/manager/quizz/"), !languageNavigationPaths.contains(observed.path),
              var components=URLComponents(url:observed,resolvingAgainstBaseURL:false) else { return }
        languageNavigationPaths.insert(observed.path)
        if components.queryItems?.contains(where:{$0.name=="lng" && $0.value==requestedUILanguage})==true { return }
        components.queryItems=(components.queryItems ?? []).filter{$0.name != "lng"}+[URLQueryItem(name:"lng",value:requestedUILanguage)]
        guard let localized=components.url else { return }
        web.load(URLRequest(url:localized,cachePolicy:.reloadIgnoringLocalCacheData))
    }

    private func snapshot(record:Bool) {
        if capturing { pendingRecord = pendingRecord || record;return }
        capturing=true
        web.evaluateJavaScript(snapshotJS) { [weak self] value,error in
            guard let self else { return }
            self.capturing=false
            defer {
                if self.pendingRecord {
                    self.pendingRecord=false
                    DispatchQueue.main.async { self.snapshot(record:true) }
                }
            }
            let directory=self.evidenceDirectory
            var data = value as? [String:Any] ?? [:]
            if record { self.recordCount += 1 }
            data["nativeRecordCount"]=self.recordCount
            data["nativeScreenshotAcknowledged"]=FileManager.default.fileExists(atPath:directory.appendingPathComponent(String(format:"phase-%02d.ack",self.recordCount)).path)
            data["nativeKeyboardVisible"]=self.keyboardVisible
            data["nativeKeyboardFrame"]=["x":self.keyboardFrame.minX,"y":self.keyboardFrame.minY,"width":self.keyboardFrame.width,"height":self.keyboardFrame.height]
            data["nativeWebBounds"]=["width":self.web.bounds.width,"height":self.web.bounds.height]
            data["nativeError"]=error?.localizedDescription ?? self.navigationError
            data["expectedSourceCommit"]=self.sourceCommit
            data["expectedIndexSha256"]=self.indexSHA
            data["requestedUILanguage"]=self.requestedUILanguage
            data["nativeDeviceBounds"]=["width":self.view.window?.bounds.width ?? 0,"height":self.view.window?.bounds.height ?? 0]
            data["observedAt"]=ISO8601DateFormatter().string(from:Date())
            guard let json=try? JSONSerialization.data(withJSONObject:data,options:[.sortedKeys]),
                  let _=String(data:json,encoding:.utf8) else { return }
            var published=data
            published.removeValue(forKey:"observedAt")
            if let publishedJSON=try? JSONSerialization.data(withJSONObject:published,options:[.sortedKeys]),
               let publishedText=String(data:publishedJSON,encoding:.utf8),
               self.status.accessibilityValue != publishedText {
                self.status.accessibilityValue=publishedText
            }
            let statusText="Native iPad QA · \(self.sourceCommit.prefix(8)) · \(self.recordCount)"
            if self.status.text != statusText { self.status.text=statusText }
            try? json.write(to:directory.appendingPathComponent("state.json"),options:.atomic)
            if record {
                let name=String(format:"phase-%02d.json",self.recordCount)
                try? json.write(to:directory.appendingPathComponent(name),options:.atomic)
            }
            if let href=data["href"] as? String { self.applyRequestedLanguage(toObservedHref:href) }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { snapshot(record:false) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { navigationError=error.localizedDescription;snapshot(record:false) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { navigationError=error.localizedDescription;snapshot(record:false) }
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge, completionHandler:@escaping (URLSession.AuthChallengeDisposition,URLCredential?)->Void) {
        let protection=challenge.protectionSpace
        guard protection.authenticationMethod==NSURLAuthenticationMethodServerTrust,
              protection.host==entryURL.host,protection.port==entryURL.port,
              let trust=protection.serverTrust,
              let chain=SecTrustCopyCertificateChain(trust) as? [SecCertificate],
              let certificate=chain.first else { completionHandler(.performDefaultHandling,nil);return }
        let bytes=SecCertificateCopyData(certificate) as Data
        let hash=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
        guard hash==leafSHA else { completionHandler(.cancelAuthenticationChallenge,nil);return }
        completionHandler(.useCredential,URLCredential(trust:trust))
    }
}
